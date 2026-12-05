#!/usr/bin/env python3
"""The outline map (components/outline-map.js) in Chromium, as a person and as an agent.

The map's tree is UI SDK's (`ui-tree`): an agent sees it in UI SDK's snapshot and opens a branch
or moves to a node with act, with no tool written for it, and a person still uses the mouse, a
finger and the keys. What is open stays in the URL and in the tab.

    python3 packages/docs-site/test/outline_map_agente.py

Needs Python Playwright with its Chromium (`pip install playwright && playwright install chromium`).
"""
import json
import pathlib
import socket
import subprocess
import sys
import time
import urllib.parse
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
PAGE = "componentes/outline-map"
MAP = "ui-tree[aria-label='docs-site']"

failures = []


def check(name, ok, why=""):
    print(f"  {'✓' if ok else '✗'} {name}{'' if ok else f': {why}'}")
    if not ok:
        failures.append(f"{name}: {why}")


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main():
    port = free_port()
    server = subprocess.Popen(["node", str(ROOT / "bin/serve.mjs"), str(ROOT / "docs"), "--port", str(port)],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(f"http://localhost:{port}/")
                break
            except OSError:
                time.sleep(0.1)
        with sync_playwright() as p:
            browser = p.chromium.launch()
            base = f"http://localhost:{port}/"
            as_a_person(browser, base, 1200, 900)
            as_a_person(browser, base, 390, 844)
            as_an_agent(browser, base)
            reduced_motion(browser, base)
            browser.close()
    finally:
        server.terminate()
        server.wait()
    print(f"FALLA: {len(failures)} problemas" if failures else "OK: 0 problemas")
    sys.exit(1 if failures else 0)


def open_page(context, url):
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(url)
    ready(page)
    return page, errors


def ready(page):
    page.wait_for_selector(f"{MAP} [role=treeitem][aria-level]", timeout=30000)
    page.wait_for_timeout(400)


def shown(page):
    """The rows a person can see, by their address."""
    return page.evaluate(f"[...document.querySelectorAll(\"{MAP} ui-tree-item\")].filter((i) => !i.parentElement.closest('[hidden]')).map((i) => i.getAttribute('value'))")


def expanded(page):
    return sorted(page.evaluate(f"[...document.querySelectorAll(\"{MAP} ui-tree-item[aria-expanded=true]\")].map((i) => i.getAttribute('value'))"))


def focused(page):
    return page.evaluate("document.activeElement?.getAttribute('value')")


def opened_in_url(page):
    query = page.url.split("?", 1)[1] if "?" in page.url else ""
    for part in query.split("&"):
        if part.startswith("open="):
            return sorted(urllib.parse.unquote(part[5:]).split(","))
    return []


def no_sideways(page, label):
    w = page.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
    check(f"{label}: sin scroll horizontal", w[0] <= w[1], str(w))


def as_a_person(browser, base, width, height):
    tag = f"{width}px"
    phone = width < 500
    print(f"#/{PAGE} como persona, {tag}")
    context = browser.new_context(viewport={"width": width, "height": height}, has_touch=phone)
    page, errors = open_page(context, base + "#/" + PAGE)

    check(f"{tag}: arranca con el primer nivel cerrado", shown(page) == ["tutoriales", "guias-practicas", "referencia"] and expanded(page) == [], f"{shown(page)} {expanded(page)}")
    check(f"{tag}: 'Cerrar todo' no se ve con todo cerrado", page.evaluate("document.querySelector('.as-om-collapse').hidden"))
    check(f"{tag}: una sola parada de Tab en el árbol", page.evaluate(f"document.querySelectorAll(\"{MAP} [tabindex='0']\").length") == 1)
    no_sideways(page, f"{tag} primer nivel")

    # The keys: into the tree, open a branch, down to a page, open it, come back.
    page.focus(f"{MAP} [tabindex='0']")
    for _ in range(2):
        page.keyboard.press("ArrowDown")
    check(f"{tag}: ↓↓ llega a Referencia", focused(page) == "referencia", focused(page))
    page.keyboard.press("ArrowRight")
    check(f"{tag}: → abre la rama y la URL lo dice", expanded(page) == ["referencia"] and opened_in_url(page) == ["referencia"], f"{expanded(page)} {page.url}")
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowDown")
    check(f"{tag}: → baja al hijo, lo abre y ↓ llega a una página", focused(page) == "referencia/componentes/annotated-block", focused(page))
    ring = page.evaluate("getComputedStyle(document.activeElement.querySelector('.as-om-item')).outlineStyle")
    check(f"{tag}: la fila del foco se marca", ring == "solid", ring)
    page.evaluate("window.scrollTo(0, 120)")
    y_before = page.evaluate("window.scrollY")
    page.keyboard.press("Enter")
    page.wait_for_function("location.hash.startsWith('#/componentes/annotated-block')")
    page.wait_for_timeout(500)
    check(f"{tag}: Enter abre la página del punto", page.evaluate("document.querySelector('article h1, #main h1')?.textContent.trim()") == "annotated-block", page.url)
    page.go_back()
    ready(page)
    page.wait_for_timeout(300)
    check(f"{tag}: al volver, la URL tiene las ramas abiertas", opened_in_url(page) == ["referencia/componentes"], page.url)
    check(f"{tag}: al volver, siguen abiertas", expanded(page) == ["referencia", "referencia/componentes"], f"{expanded(page)}")
    check(f"{tag}: al volver, el foco está en la fila de la que salió", focused(page) == "referencia/componentes/annotated-block", focused(page))
    check(f"{tag}: al volver, la página está donde estaba", abs(page.evaluate("window.scrollY") - y_before) <= 1, f"{page.evaluate('window.scrollY')} vs {y_before}")

    # The other keys.
    page.keyboard.press("ArrowLeft")
    check(f"{tag}: ← en una página sube a su rama", focused(page) == "referencia/componentes", focused(page))
    page.keyboard.press("ArrowLeft")
    check(f"{tag}: ← en una rama abierta la cierra", expanded(page) == ["referencia"] and opened_in_url(page) == ["referencia"], f"{expanded(page)} {page.url}")
    page.keyboard.press("End")
    check(f"{tag}: End va a la última fila", focused(page) == "referencia/glosario-del-repo", focused(page))
    page.keyboard.press("Home")
    page.keyboard.press("g")
    check(f"{tag}: una letra salta al próximo nombre que empieza con ella", focused(page) == "guias-practicas", focused(page))

    # The pointer on a row that is both a page and a branch: the square opens it, the name goes.
    tap = page.tap if phone else page.click
    tap(f"{MAP} ui-tree-item[value='guias-practicas'] > .as-om-row .as-om-handle")
    row = "guias-practicas/resumenes-de-pr"
    tap(f"{MAP} ui-tree-item[value='{row}'] > .as-om-row .as-om-handle")
    check(f"{tag}: el cuadrado de una fila con página la abre y no sale del mapa", row in expanded(page) and page.url.split("?")[0].endswith(PAGE), f"{expanded(page)} {page.url}")
    refs = page.evaluate(f"[...document.querySelectorAll(\"{MAP} ui-tree-item[value='{row}'] ui-tree-item[data-ref]\")].length")
    check(f"{tag}: muestra su referencia punteada", refs == 1, str(refs))
    no_sideways(page, f"{tag} tres niveles")
    tap(f"{MAP} ui-tree-item[value='{row}'] > .as-om-row a")
    page.wait_for_function("location.hash.startsWith('#/resumenes-de-pr')")
    check(f"{tag}: el nombre de esa fila abre su página", True)
    page.go_back()
    ready(page)

    # Close everything.
    page.evaluate("window.scrollTo(0, 0)")
    page.click(".as-om-collapse")
    page.wait_for_timeout(200)
    check(f"{tag}: 'Cerrar todo' cierra todo y limpia la URL", expanded(page) == [] and opened_in_url(page) == [], f"{expanded(page)} {page.url}")

    # A shared link: two branches, one of them deep.
    page.goto(base + "#/" + PAGE + "?open=tutoriales,referencia%2Fcomponentes")
    page.reload()
    ready(page)
    check(f"{tag}: un link con ?open= abre esas ramas y las de arriba", expanded(page) == ["referencia", "referencia/componentes", "tutoriales"], f"{expanded(page)}")
    no_sideways(page, f"{tag} link compartido")
    page.screenshot(path=str(pathlib.Path("/tmp") / f"outline-map-{width}.png"), full_page=True)

    check(f"{tag}: sin errores en la consola", not errors, f"{errors[:3]}")
    context.close()


def as_an_agent(browser, base):
    print(f"#/{PAGE} como agente")
    context = browser.new_context(viewport={"width": 1200, "height": 900})
    page, errors = open_page(context, base + "#/" + PAGE)

    snap = lambda: page.evaluate("window.agent.snapshot().find((e) => e.label === 'docs-site')")
    act = lambda steps: page.evaluate("(steps) => window.agent.act({ steps })", steps)

    entry = snap() or {}
    values = [i["value"] for i in entry.get("items", [])]
    check("el snapshot lista el mapa con sus ramas abiertas y sus acciones", entry.get("component") == "tree" and entry.get("expanded") == [] and {"expand", "collapse", "setValue"} <= set(entry.get("actions", [])), json.dumps(entry)[:300])
    check("el snapshot nombra cada punto con su dirección, también los de ramas cerradas", "referencia/componentes/stepper" in values and "tutoriales/getting-started" in values, f"{values[:6]}")
    labels = [i["label"] for i in entry.get("items", [])]
    check("el nombre de un punto no arrastra su descripción", "stepper" in labels, f"{labels[:8]}")

    act([{"ref": "docs-site", "action": "expand", "args": ["tutoriales"]}])
    page.wait_for_timeout(200)
    check("act expand abre la rama también para la persona, y la URL lo dice", expanded(page) == ["tutoriales"] and opened_in_url(page) == ["tutoriales"], f"{expanded(page)} {page.url}")

    act([{"ref": "docs-site", "action": "setValue", "args": ["referencia/componentes/stepper"]}])
    page.wait_for_timeout(400)
    seen = page.evaluate(f"(() => {{ const r = document.querySelector(\"{MAP} ui-tree-item[value='referencia/componentes/stepper'] .as-om-row\").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }})()")
    check("act setValue va a un punto: abre el camino, lo enfoca y lo trae a la vista", "referencia/componentes" in expanded(page) and focused(page) == "referencia/componentes/stepper" and seen, f"{expanded(page)} {focused(page)} {seen}")

    out = act([{"ref": "docs-site", "action": "expand", "args": ["no-existe"]}])
    why = json.dumps(out, ensure_ascii=False)
    check("un punto que no está se rechaza con los que hay", out.get("ok") is False and "Tutoriales" in why, why[:240])

    act([{"ref": "docs-site", "action": "collapseAll"}])
    page.wait_for_timeout(200)
    check("act collapseAll cierra todo", expanded(page) == [] and opened_in_url(page) == [], f"{expanded(page)} {page.url}")

    # The agent sees what the person did.
    page.click(f"{MAP} ui-tree-item[value='guias-practicas'] > .as-om-row .as-om-handle")
    check("el snapshot sigue lo que abre la persona", (snap() or {}).get("expanded") == ["guias-practicas"], json.dumps(snap())[:200])

    # A second map on the page, from a JSON file, keeps its own branches next to the first one's.
    page.evaluate("window.agent.act({ steps: [{ ref: 'Ejemplo JSON', action: 'expand', args: ['quien-lo-usa'] }] })")
    page.wait_for_timeout(200)
    check("un mapa desde JSON: el agente lo abre y la URL guarda los dos", opened_in_url(page) == ["guias-practicas", "quien-lo-usa"], page.url)

    check("sin errores en la consola", not errors, f"{errors[:3]}")
    context.close()


def reduced_motion(browser, base):
    print(f"#/{PAGE} con movimiento reducido")
    context = browser.new_context(viewport={"width": 1200, "height": 900}, reduced_motion="reduce")
    page, _ = open_page(context, base + "#/" + PAGE)
    page.click(f"{MAP} ui-tree-item[value='tutoriales'] > .as-om-row .as-om-handle")
    name = page.evaluate(f"getComputedStyle(document.querySelector(\"{MAP} ui-tree-item[value='tutoriales'] > ui-tree-group > ui-tree-item\")).animationName")
    check("con movimiento reducido, las filas no se animan al abrir", name == "none", name)
    context.close()


if __name__ == "__main__":
    main()
