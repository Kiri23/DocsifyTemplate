#!/usr/bin/env python3
"""The run button (plugins/run-button.js) in Chromium, as a person and as an agent.

A person pastes the key once, taps Run and reads the output. An agent runs the same button through
UI SDK's act; it reads a normal output right away and a private one only after the person says yes.
The runner is faked at the network, with the protocol of plugins/run-client.js.

    python3 packages/docs-site/test/run_button_agente.py

Needs Python Playwright with its Chromium (`pip install playwright && playwright install chromium`).
"""
import functools
import http.server
import json
import pathlib
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
KEY = "the-key"
MARKDOWN = "## Answer\n\n**bold** <img src=x onerror=alert(1)>\n\n| a | b |\n|---|---|\n| 1 | 2 |\n"
failures = []


def check(name, ok, why=""):
    print(f"  {'✓' if ok else '✗'} {name}{'' if ok else f': {why}'}")
    if not ok:
        failures.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def runner(route):
    request = route.request
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type"}
    if request.method == "OPTIONS":
        return route.fulfill(status=204, headers=cors)
    if request.headers.get("authorization") != f"Bearer {KEY}":
        return route.fulfill(status=401, headers=cors, body="{}")
    body = json.loads(request.post_data)
    text = MARKDOWN if body["id"] == "markdown" else f"output of {body['id']}{' with ' + body['input'] if 'input' in body else ''}\n"
    lines = [{"texto": text}, {"fin": {"codigo": 0, "cortado": None}}]
    return route.fulfill(status=200, headers=cors, body="".join(json.dumps(line) + "\n" for line in lines))


def act(command, *actions):
    """The page code of an agent that finds a button by its label and takes these actions on its ref."""
    return f"""(() => {{
      const ref = window.agent.snapshot().find((e) => e.label === 'Run: {command}').ref;
      return window.agent.act({{ steps: {json.dumps(actions)}.map((action) => ({{ ref, action }})) }});
    }})()"""


def run(page):
    buttons = page.locator(".run-button")
    status = "document.querySelector('.run-button').dataset.status"
    check("only the marked examples have a button", buttons.count() == 4, buttons.count())
    out = page.evaluate(act("getprop", "run"))
    check("without the key the agent is told why", not out["ok"] and "key" in out["error"]["message"], out)

    field = page.locator(".run-key:not([hidden]) input").first
    buttons.first.click()
    field.fill("bad")
    page.keyboard.press("Enter")
    page.wait_for_function(f"{status} === 'failed'")
    field.fill(KEY)
    page.keyboard.press("Enter")
    page.wait_for_function(f"{status} === 'done'")
    text = page.evaluate("document.querySelector('as-run-button').example.text()")
    check("a person pastes the key and sees the output", text == "output of open\n", text)
    check("the output is not in the page's DOM", "output of" not in page.content())

    out = page.evaluate(act("getprop", "run", "output"))
    check("an agent runs it and reads it", out["ok"] and out["steps"][1]["result"]["text"] == "output of open\n", out)

    person = page.locator(".run-input textarea")
    person.fill("typed by hand")
    page.locator(".run-button").nth(2).click()
    page.wait_for_function("document.querySelectorAll('.run-button')[2].dataset.status === 'done'")
    text = page.evaluate("document.querySelectorAll('as-run-button')[2].example.text()")
    check("a person's text goes to the example", text == "output of echo with typed by hand\n", text)

    def with_text(value):
        return page.evaluate('''(value) => {
          const ref = window.agent.snapshot().find((e) => e.label === 'Run: echo it').ref;
          return window.agent.act({ steps: [{ ref: 'Your text', action: 'setValue', args: [value] }, { ref, action: 'run' }, { ref, action: 'output' }] });
        }''', value)

    out = with_text("by the agent")
    check("an agent writes in the same field, runs it and reads it", out["ok"] and out["steps"][-1]["result"]["text"] == "output of echo with by the agent\n", out)
    check("the reader sees what the agent wrote", person.input_value() == "by the agent", person.input_value())
    for value, why in (("", "Write something"), ("x" * 21, "too long")):
        out = with_text(value)
        check(f"a text of {len(value)} characters does not run", not out["ok"] and why in out["error"]["message"], out)

    drawn = """(() => {
      const button = document.querySelectorAll('as-run-button')[3];
      const box = button.parentElement.querySelector('.run-output');
      return { text: button.example.text(), height: box.getBoundingClientRect().height };
    })()"""
    page.evaluate("""(() => {
      const set = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML').set;
      Object.defineProperty(Element.prototype, 'innerHTML', { configurable: true, get() { return ''; }, set(html) { if (this.className === 'md') window.drawn = this; set.call(this, html); } });
    })()""")
    page.locator(".run-button").nth(3).click()
    page.wait_for_function("document.querySelectorAll('.run-button')[3].dataset.status === 'done'")
    page.wait_for_timeout(100)
    seen = page.evaluate("({ tags: ['strong', 'table', 'img'].map((tag) => window.drawn.querySelectorAll(tag).length), text: window.drawn.innerText })")
    check("a Markdown output is drawn, with its HTML as text", seen["tags"] == [2, 1, 0] and "**" not in seen["text"] and "<img" in seen["text"], seen)
    check("an agent still gets its Markdown", page.evaluate(drawn)["text"] == MARKDOWN)

    def ask(answer):
        page.evaluate(f"window.answer = {act('clipboard-get', 'run', 'output')}; 0")
        page.wait_for_selector("dialog.run-ask")
        answer()
        return page.evaluate("window.answer")

    def by_code_then_no():
        page.evaluate("document.querySelector('.run-allow').click()")
        check("a click made by code doesn't count", page.locator("dialog.run-ask").count() == 1)
        page.click(".run-deny")

    out = ask(by_code_then_no)
    check("a private output, the person says no", not out["ok"] and "output of" not in json.dumps(out), out)
    out = ask(lambda: page.keyboard.press("Escape"))
    check("closing the question is a no", not out["ok"], out)
    out = page.evaluate("""(async () => {
      const agent = (await import('@ui-sdk/web/agent')).createAgent({ allow: () => true });
      const ref = agent.snapshot().find((e) => e.label === 'Run: clipboard-get')?.ref;
      return ref ? agent.act({ steps: [{ ref, action: 'output' }] }) : { ok: false };
    })()""")
    check("an agent that skips the question gets nothing", not out["ok"] and "output of" not in json.dumps(out), out)
    out = ask(lambda: page.click(".run-allow"))
    check("a private output, the person says yes", out["ok"] and out["steps"][1]["result"]["text"] == "output of private\n", out)


def main():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 412, "height": 915})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("http://127.0.0.1:4551/**", runner)
        page.goto(f"http://127.0.0.1:{server.server_port}/test/fixtures/run-button/index.html", wait_until="commit")
        page.wait_for_selector("as-run-button", timeout=60000)
        run(page)
        browser.close()
    server.shutdown()
    check("no page errors", not errors, errors)
    print(f"FALLA: {len(failures)} problemas" if failures else "OK: 0 problemas")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
