"""Optional local PDF-to-evidence helper. Produces candidates only, never writes research memory."""
import argparse
import hashlib
import json
import shutil
import subprocess
from pathlib import Path
from time import perf_counter

import requests
from lxml import etree
from langextract import data, extract, resolver
from langextract.providers.openai import OpenAILanguageModel


def offsets(text, quote, start, end):
    if not quote or text[start:end] != quote or text.find(quote) != text.rfind(quote):
        return None
    return [len(text[:i].encode("utf-16-le")) // 2 for i in (start, end)]


def align(text, quote):
    items = list(resolver.Resolver().align(
        [data.Extraction(extraction_class="claim", extraction_text=quote)], text,
        token_offset=0, char_offset=0, enable_fuzzy_alignment=False))
    span = items[0].char_interval if items else None
    return offsets(text, quote, span.start_pos, span.end_pos) if span else None


def grobid(path, port):
    # Preserve TEI paragraph boundaries. The PDF, TEI text and local reader's
    # text are different versions and must never share raw character offsets.
    if path.stat().st_size > 25_000_000:
        raise ValueError("PDF limit is 25 MB")
    pdf = path.read_bytes()
    if not pdf.startswith(b"%PDF"):
        raise ValueError("Expected PDF input")
    opts = {"consolidateHeader": "0", "consolidateCitations": "0",
            "teiCoordinates": ["p", "biblStruct", "title", "ref", "s"],
            "segmentSentences": "1"}
    with requests.Session() as session:
        session.trust_env = False
        response = session.post(f"http://127.0.0.1:{port}/api/processFulltextDocument",
                                files={"input": ("paper.pdf", pdf, "application/pdf")},
                                data=opts, allow_redirects=False, timeout=120)
    if response.status_code != 200:
        raise ValueError(f"GROBID returned {response.status_code}")
    root = etree.fromstring(response.content, etree.XMLParser(resolve_entities=False, no_network=True))
    ns = {"t": "http://www.tei-c.org/ns/1.0"}
    def text(node):
        return " ".join("".join(node.itertext()).split())
    passages = []
    for p in root.xpath("//t:abstract//t:p | //t:body//t:p", namespaces=ns):
        coords = p.get("coords") or ";".join(p.xpath(".//t:s/@coords", namespaces=ns))
        sentences = [text(s) for s in p.xpath("./t:s", namespaces=ns)]
        paragraph = " ".join(sentences) if sentences else text(p)
        if paragraph:
            passages.append({"text": paragraph, "coords": coords,
                             "firstSentence": sentences[0] if sentences else None})
    return {"pdfHash": hashlib.sha256(pdf).hexdigest(),
            "title": root.xpath("string(//t:titleStmt/t:title)", namespaces=ns).strip(),
            "references": len(root.xpath("//t:listBibl/t:biblStruct", namespaces=ns)),
            "paragraphs": passages}


def propose(text, port):
    model = OpenAILanguageModel(model_id="qwen2.5", api_key="local",
                               base_url=f"http://127.0.0.1:{port}/v1", temperature=0, max_workers=1)
    doc = extract(text_or_documents=text, model=model, max_workers=1,
                  prompt_description="Extract the first complete sentence verbatim as claim. Do not paraphrase.",
                  examples=[data.ExampleData(text="We report a new result. Details follow.", extractions=[
                      data.Extraction(extraction_class="claim", extraction_text="We report a new result.")])],
                  resolver_params={"enable_fuzzy_alignment": False}, show_progress=False,
                  use_schema_constraints=False, fence_output=False, fetch_urls=False)
    out = []
    for item in doc.extractions or []:
        if item.extraction_class != "claim" or not item.char_interval:
            continue
        quote = item.extraction_text
        span = offsets(text, quote, item.char_interval.start_pos, item.char_interval.end_pos)
        if span and len(quote) <= 1200:
            out.append({"quote": quote, "utf16": span,
                        "quoteHash": hashlib.sha256(quote.encode()).hexdigest()})
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("pdf", type=Path, nargs="+")
    parser.add_argument("--grobid-port", type=int, default=8070)
    parser.add_argument("--model-port", type=int)
    parser.add_argument("--summary", action="store_true")
    args = parser.parse_args()
    if (align("\U0001f600 Zebra wins.", "Zebra wins.") != [3, 14]
            or align("A cat. A cat.", "A cat.") is not None
            or align("One red car.", "One blue car.") is not None):
        raise ValueError("Evidence range validation failed")
    for path in args.pdf:
        start = perf_counter()
        result = grobid(path, args.grobid_port)
        elapsed = perf_counter()
        paragraphs = result["paragraphs"]
        for i, p in enumerate(paragraphs):
            p["index"] = i
            p["textHash"] = hashlib.sha256(p["text"].encode()).hexdigest()
        if args.model_port:
            paragraphs[0]["candidates"] = propose(paragraphs[0]["text"], args.model_port)
            node = shutil.which("node")
            if not node:
                raise FileNotFoundError("Node.js required for evidence validation")
            checked = subprocess.run(
                [node, str(Path(__file__).with_name("bench-spans.ts"))],
                input=json.dumps({"pdfHash": result["pdfHash"], "paragraph": paragraphs[0]}),
                encoding="utf8", check=True, capture_output=True, timeout=20)
            result["reviewCandidates"] = json.loads(checked.stdout)
        if args.summary:
            candidates = paragraphs[0].get("candidates", [])
            result.update(file=path.name, grobidMs=round((elapsed-start)*1000),
                          langExtractMs=round((perf_counter()-elapsed)*1000),
                          paragraphs=len(paragraphs), located=sum(bool(p["coords"]) for p in paragraphs),
                          firstLocated=bool(paragraphs[0]["coords"]), exactCandidates=len(candidates),
                          exactFirstSentence=any(c["quote"] == paragraphs[0]["firstSentence"]
                                                 for c in candidates))
        print(json.dumps(result, ensure_ascii=True), flush=True)


if __name__ == "__main__":
    main()
