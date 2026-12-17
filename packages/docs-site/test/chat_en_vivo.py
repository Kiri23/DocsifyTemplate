#!/usr/bin/env python3
"""The docs chat (docs/chat/plugin.js over agente/chat.js) live, in Chromium, against a deploy
whose /api/chat reaches a real model: two conversations, as a reader has them.

1. On the stepper page it asks how to mark a stepper: the model must `read` the page and quote it,
   with a link to the page.
2. On the outline-map page it asks to open a branch of the map: the model must `act`, and the
   branch must be open for the person too.

It prints every tool call and the answer. The deploy can be private: --header goes only to its host.

    python3 packages/docs-site/test/chat_en_vivo.py --url https://<vm>.exe.xyz \\
      --header "X-Exedev-Authorization: Bearer <token de la VM>"

Needs Python Playwright with its Chromium. It spends a few model calls, so it is not in npm test.
"""
import argparse
import json
import re
import sys
import urllib.parse

from playwright.sync_api import sync_playwright

MAP = "ui-tree[aria-label='docs-site']"
failures = []


def check(name, ok, why=""):
    print(f"  {'✓' if ok else '✗'} {name}{'' if ok else f': {why}'}")
    if not ok:
        failures.append(f"{name}: {why}")


def ask(page, question):
    """Asks in the open panel and waits for the answer or the error; returns this turn's transcript."""
    before = len(page.evaluate("window.companionChat.transcript()"))
    page.fill(".companion-form textarea", question)
    page.click("button.companion-send")
    page.wait_for_function(
        f"window.companionChat.transcript().slice({before}).some((t) => t.role === 'assistant' || t.role === 'error')",
        timeout=180000,
    )
    turn = page.evaluate("window.companionChat.transcript()")[before:]
    for t in turn:
        if t["role"] == "tool":
            print(f"    TOOL {t['name']} {json.dumps(t['input'], ensure_ascii=False)}")
        elif t["role"] in ("assistant", "error"):
            print(f"    {t['role'].upper()}:\n" + "\n".join(f"      {line}" for line in t["text"].splitlines()))
    return turn


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", required=True, help="the site's address, like https://<vm>.exe.xyz")
    parser.add_argument("--header", action="append", default=[], help='"Name: value", sent only to the site')
    args = parser.parse_args()
    base = args.url.rstrip("/") + "/"
    host = urllib.parse.urlparse(base).netloc
    headers = dict(h.split(": ", 1) for h in args.header)

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        if headers:
            page.route("**/*", lambda route: route.continue_(
                headers={**route.request.headers, **headers}) if urllib.parse.urlparse(route.request.url).netloc == host else route.continue_())
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        print("1 · read and quote (Responder, componentes/stepper)")
        page.goto(base + "#/componentes/stepper")
        page.wait_for_selector("button.companion-launcher", timeout=30000)
        page.click("button.companion-launcher")
        check("the panel opens on the page the reader is on", "componentes/stepper.md" in page.inner_text(".companion-where"), page.inner_text(".companion-where"))
        turn = ask(page, "¿Cómo marco una lista para que salga como stepper? Citá la página.")
        answer = next((t["text"] for t in turn if t["role"] == "assistant"), "")
        reads = [t for t in turn if t["role"] == "tool" and t["name"] == "read"]
        check("the model read a page before answering", bool(reads), [t.get("name") for t in turn])
        read_text = " ".join(json.dumps(t["result"], ensure_ascii=False) for t in reads)
        quotes = [q for q in re.findall(r"[\"“]([^\"”]{12,})[\"”]", answer)]
        quoted = [q for q in quotes if q.replace("`", "") in read_text.replace("`", "").replace("\\n", " ")]
        check("it quotes words that are on the page it read", bool(quoted), f"quotes={quotes}")
        check("it links the page it rests on", "#/componentes/stepper" in answer, answer[:200])
        check("the answer is drawn with its link", page.locator(".companion-answer a[href^='#/componentes/stepper']").count() > 0)

        print("2 · act on the page (componentes/outline-map)")
        page.goto(base + "#/componentes/outline-map")
        page.wait_for_selector(f"{MAP} [role=treeitem][aria-level]", timeout=30000)
        open_before = page.evaluate(f"[...document.querySelectorAll(\"{MAP} ui-tree-item[aria-expanded=true]\")].length")
        turn = ask(page, "Abrí la rama Referencia del mapa de esta página.")
        acts = [t for t in turn if t["role"] == "tool" and t["name"] == "act"]
        check("the model used act", bool(acts), [t.get("name") for t in turn])
        opened = page.evaluate(f"[...document.querySelectorAll(\"{MAP} ui-tree-item[aria-expanded=true]\")].map((i) => i.getAttribute('value'))")
        check("the branch is open for the person too", "referencia" in opened and len(opened) > open_before, f"{opened}")
        check("no errors on the page", not errors, errors)
        browser.close()

    if failures:
        print(f"\n{len(failures)} failed")
        sys.exit(1)
    print("\nall passed")


if __name__ == "__main__":
    main()
