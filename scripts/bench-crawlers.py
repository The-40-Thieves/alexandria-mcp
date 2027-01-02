"""Local fixtures only. Run from the repository root with the optional trial dependencies."""
import base64
import json
import os
import re
import shutil
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from subprocess import check_output
from threading import Thread
from time import perf_counter
from urllib.parse import urlsplit

import trafilatura

PANDA = "lightpanda/browser@sha256:bede6d342dce4875035981ecabd3b536cadf348dfdba8a287274835cf607ac9c"
facts = {"/": "Oak counted eleven units.", "/study": "Pine counted seven units.",
         "/js": "Birch counted thirteen units."}


def html(path):
    body = facts[path] if path != "/js" else "Loading the results."
    script = "" if path != "/js" else f"<script>document.getElementById('result').textContent='{facts[path]}'</script>"
    return f"""<!doctype html><html><head><title>Study report</title></head><body>
    <nav><a href="/study">Study</a><a href="/js">Results</a>
    <a href="/study#again">Repeated</a><a href="/">Back</a></nav>
    <main><article><h1>Results in the field</h1><p id="result">{body}</p>
    <p>Investigators compared tree populations by counting all the samples taken at a single site.
    They recorded the total for each tree in a separate table after removing duplicate records.</p>
    </article></main>{script}<footer>FooterNoise</footer></body></html>"""


class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/robots.txt":
            data = b"User-agent: *\nAllow: /\n"
        elif self.path in facts:
            data = html(self.path).encode()
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/plain" if self.path == "/robots.txt" else "text/html")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def run(program, *args, cwd=None):
    if program == "spider":
        suffix = ".exe" if os.name == "nt" else ""
        binary = Path("data/2268-target/debug/alexandria-spider-trial" + suffix).resolve(strict=True)
    elif program in ("node", "docker"):
        binary = shutil.which(program)
        if not binary:
            raise FileNotFoundError(program)
    else:
        raise ValueError("Unknown crawler executable")
    allowed = {"PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "TEMP", "TMP", "APPDATA",
               "LOCALAPPDATA", "PROGRAMDATA", "DOCKER_HOST", "DOCKER_CONTEXT"}
    env = {k: v for k, v in os.environ.items() if k.upper() in allowed}
    return check_output([binary, *args], cwd=cwd, timeout=50, encoding="utf8",
                        env={**env, "CRAWLEE_PERSIST_STORAGE": "false",
                             "CRAWLEE_LOG_LEVEL": "OFF"}).strip()


def check(name, rows, start):
    hits = set()
    noise = 0
    for url, page in rows:
        path = urlsplit(url).path
        text = trafilatura.extract(page, include_comments=False) or ""
        if path in facts and facts[path] in text:
            hits.add(path)
        noise += int("FooterNoise" in text)
    print(json.dumps(dict(engine=name, pages=len(rows), matched=sorted(hits),
                          footerLeaks=noise, ms=round(1000*(perf_counter()-start)))), flush=True)


def main():
    with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        port = str(server.server_port)
        start = perf_counter()
        check("Spider", json.loads(run("spider", port)), start)
        start = perf_counter()
        js = """
        const { CheerioCrawler } = require('@crawlee/cheerio');
        const rows=[];
        const crawler=new CheerioCrawler({maxRequestsPerCrawl:5,maxConcurrency:2,maxRequestRetries:0,
          async requestHandler({request,body,enqueueLinks}){
            rows.push([request.url,body.toString()]);
            await enqueueLinks({strategy:'same-origin'});
          }});
        crawler.run([process.argv[1]]).then(()=>console.log(JSON.stringify(rows)));
        """
        out = run("node", "-e", js, "http://127.0.0.1:"+port+"/", cwd="data/2268-js")
        check("Crawlee", json.loads(out.splitlines()[-1]), start)
        server.shutdown()
    start = perf_counter()
    origin = run("docker", "run", "-d", "--rm", "--network", "none", "node:24-bookworm-slim",
                 "node", "-e", "require('http').createServer((q,r)=>{r.setHeader('Content-Type','text/html');"
                 "r.end(Buffer.from('" + base64.b64encode(html("/js").encode()).decode() +
                 "','base64'))}).listen(8080,'127.0.0.1');setTimeout(()=>process.exit(),60000)")
    if not re.fullmatch("[0-9a-f]{64}", origin):
        raise ValueError("Unexpected fixture container ID")
    try:
        url = "http://127.0.0.1:8080/js"
        rendered = run("docker", "run", "--rm", "--network", "container:"+origin, "-e",
                       "LIGHTPANDA_DISABLE_TELEMETRY=true", PANDA, "lightpanda", "fetch",
                       "--dump", "html", url)
        check("Lightpanda", [(url, rendered)], start)
    finally:
        run("docker", "stop", "-t", "2", origin)


if __name__ == "__main__":
    main()
