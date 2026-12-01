"""Builds a single-file web demo of the Yard Bros CRM (no server needed).

The demo uses demo/backend.js in place of server.js and keeps its data in the
viewer's browser. Usage: python3 demo/build.py OUTPUT.html [--standalone]
"""
import base64, pathlib, sys

root = pathlib.Path(__file__).resolve().parent.parent
read = lambda p: (root / p).read_text()

def swap(text, old, new):
    assert old in text, f"build: could not find {old[:60]!r}"
    return text.replace(old, new)

logo_path = root / "public" / "logo.png"
if logo_path.exists():
    logo = "data:image/png;base64," + base64.b64encode(logo_path.read_bytes()).decode()
else:
    logo = "data:image/svg+xml;base64," + base64.b64encode(read("public/logo.svg").encode()).decode()

app = read("public/app.js")
app = swap(app, "const LOGO = '/logo-file';", "const LOGO = window.YB_LOGO;")
app = app.replace('href="#/', 'href="#')
# "settings" is a reserved page name where the demo is hosted.
app = swap(app, "{ id: 'settings', label: 'Settings' }", "{ id: 'company', label: 'Settings' }")
app = swap(app, "VIEWS.settings = async", "VIEWS.company = async")
app = swap(app, "${icon(n.id)}", "${icon(n.id === 'company' ? 'settings' : n.id)}")
app = swap(app, """        <a class="btn sm" href="${esc(inv.public_url)}" target="_blank" rel="noopener">🖨️ Open / print / PDF</a>
        <button class="btn sm" data-copy>🔗 Copy customer link</button>""",
    """        <span class="small muted" style="align-self:center">This is what your customer sees. In the live app they get a private link to view, print or save it as a PDF.</span>""")
app = swap(app, '<iframe src="${esc(inv.public_url)}"', '<iframe srcdoc="${esc(inv.public_html)}"')
app = swap(app, "Need an account? Ask a Yard Bros admin to add you.",
    "Demo accounts (password <b>demo1234</b>):<br>owner@yardbros.demo (admin) · jake@yardbros.demo (employee)")
app = swap(app, """Email delivery isn't set up on the server yet, so "Send" opens your own email app with the invoice link filled in. To send straight from the CRM, set the SMTP settings described in the README.""",
    """In this demo, "Send" opens your email app with the message filled in. The live app can email invoices directly once email is connected.""")

css = read("public/styles.css") + """
.demo-bar { background: #fff1d6; color: #5c3d00; font-size: 13px; padding: 7px 16px; display: flex; gap: 10px; align-items: center; justify-content: center; flex-wrap: wrap; text-align: center; }
.sidebar { height: calc(100vh - 34px); }
.demo-bar button { font: 600 12px inherit; font-family: inherit; border: 1px solid #e0c48a; background: #fff; border-radius: 6px; padding: 4px 10px; cursor: pointer; color: #5c3d00; }
"""

html = f"""<title>Yard Bros CRM</title>
<meta name="theme-color" content="#1d4a1f">
<style>{css}</style>
<div class="demo-bar">Demo with sample data. Anything you change stays in this browser only. <button type="button" onclick="yardBrosDemoReset()">Reset sample data</button></div>
<div id="app"></div>
<div id="modal-root"></div>
<div id="toast" role="status" aria-live="polite"></div>
<script>window.YB_LOGO = {logo!r};</script>
<script>{read("demo/backend.js")}</script>
<script>{app}</script>
"""
if "--standalone" in sys.argv:
    # A complete HTML document, for hosting on its own (e.g. GitHub Pages).
    html = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
            f'<link rel="icon" href="{logo}">\n</head>\n<body>\n{html}</body>\n</html>\n')
pathlib.Path(sys.argv[1]).write_text(html)
print("wrote", sys.argv[1], len(html), "bytes")
