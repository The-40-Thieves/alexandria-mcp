import json
import time
from pathlib import Path
from importlib.metadata import version
from docling.document_converter import DocumentConverter, PdfFormatOption
from docling.datamodel.base_models import InputFormat
from docling.datamodel.pipeline_options import PdfPipelineOptions

print(version("docling"), flush=True)
options = PdfPipelineOptions(do_ocr=False, do_table_structure=True)
converter = DocumentConverter(format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=options)})
for name in ["1706.03762v7", "1810.04805v2"]:
    path = Path("data", name + ".pdf")
    path.write_bytes(Path("data", name).read_bytes())
    t, cpu = time.perf_counter(), time.process_time()
    result = converter.convert(path)
    pages = [result.document.export_to_markdown(page_no=p) for p in sorted(result.document.pages)]
    metrics = dict(status=str(result.status), pages=len(pages), wall=time.perf_counter()-t, cpu=time.process_time()-cpu)
    print(name, metrics, flush=True)
    Path("data", name+".docling.json").write_text(json.dumps(dict(metrics=metrics, pages=pages)), encoding="utf8")
