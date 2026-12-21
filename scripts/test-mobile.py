"""Run against a built preview or Pages URL in a fresh Playwright Chromium context.

Usage: python scripts/test-mobile.py http://localhost:4173/ [msedge]
"""
import json
import sys
from pathlib import Path
from playwright.sync_api import expect, sync_playwright


def check_site(page, context, base):
    def route(path):
        page.goto(base + "#/" + path, wait_until="domcontentloaded")

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def state():
        return page.evaluate("JSON.parse(localStorage.getItem('chemquiz.state.v1'))")

    def paper(mode):
        return next(e for e in state()["exams"] if e["mode"] == mode)

    def submit_practice(key):
        page.locator(f'.option[data-key="{key}"]').click()
        button("提交答案").click()

    route("")
    page.locator(".hero").wait_for()
    page.wait_for_function("!!navigator.serviceWorker.controller", timeout=90000)
    context.set_offline(True)
    page.reload()
    page.locator(".hero").wait_for()
    route("practice/63")
    images = page.locator(".options img")
    expect(images).to_have_count(5)
    for img in images.all():
        img.evaluate("el => el.decode()")
    bank = page.evaluate("async () => (await (await fetch('./questions/chem-bank.json')).json()).questions")
    assert len(bank) == 500 and all(q["reviewStatus"] == "approved" and q["answer"] for q in bank)
    context.set_offline(False)
    print("PASS offline reload, image options and all 500 approved questions")

    route("exam")
    expect(page.locator(".banner")).to_contain_text("500 抽 100")
    button("开始仿真模拟（100 题）").click()
    page.locator(".option").first.click()
    button("答题卡").click()
    expect(page.locator(".overlay-panel .muted")).to_contain_text("已答 1 / 100，未答 99")
    expect(page.locator(".cell.answered")).to_have_count(1)
    page.locator(".cell").nth(9).click()
    saved = paper("current")
    assert len(set(saved["questionIds"])) == 100 and saved["cursor"] == 9

    route("exam/legacy")
    expect(page.locator(".banner")).to_contain_text("250 抽 100")
    button("开始老题重刷（100 题）").click()
    page.locator(".exam-qbox").wait_for()
    legacy = paper("legacy")
    old_ids = {q["id"] for q in bank if q["originalNumber"] <= 250}
    assert len(legacy["questionIds"]) == len(set(legacy["questionIds"])) == 100
    assert set(legacy["questionIds"]) <= old_ids
    assert saved["id"] != legacy["id"]
    route("exam")
    page.reload()
    expect(page.locator(".q-no")).to_have_text("第 10 / 100 题")
    assert paper("current") == saved
    route("exam/legacy")
    page.once("dialog", lambda d: d.accept())
    button("交卷").click()
    expect(page.locator(".score-num")).to_have_text("0 / 100")
    route("")
    expect(page.locator(".card").filter(has_text="最近模拟")).to_contain_text("尚无记录")
    expect(page.locator("a.card-link")).to_have_count(1)
    route("exam")
    expect(page.locator(".q-no")).to_have_text("第 10 / 100 题")
    assert paper("current") == saved
    print("PASS 500/250 pools, separate drafts, card counts, resume and home scores")

    q = bank[250]
    assert q["id"].startswith("CHEM-3A-")
    right = q["answer"][0]
    wrong = next(o["key"] for o in q["options"] if o["key"] != right)
    context.set_offline(True)
    route("practice/251")
    submit_practice(right)
    button("重做本题").click()
    page.wait_for_timeout(1200)  # Exceed the former 900ms auto-advance.
    expect(page.locator(".nav-pos")).to_have_text("251 / 500")
    submit_practice(wrong)
    button("标记不懂").click()
    for path, archive in [("wrongbook", "移出错题（已掌握）"), ("flagged", "取消标记")]:
        route(path)
        button(archive).click()
        expect(button(archive)).to_have_count(0)
        button("还是不会").click()
        expect(button(archive)).to_be_visible()
    route("stats")
    expect(page.locator(".card").filter(has_text="正确率")).to_contain_text("答对 1/2 次")
    page.reload()
    expect(page.locator(".card").filter(has_text="正确率")).to_contain_text("答对 1/2 次")
    context.set_offline(False)
    print("PASS offline redo, scoring chapter 3, archive and restore without refreshing")

    route("data")
    with page.expect_download() as download:
        button("导出学习记录（JSON）").click()
    payload = json.loads(Path(download.value.path()).read_bytes())
    original = payload["state"]
    foreign = {"app": "english-quiz", "state": {"bankId": "academic-english-1", "practice": {}}}
    file_input = page.locator("input[type=file]")
    def upload(data):
        file_input.set_input_files({"name": "backup.json", "mimeType": "application/json",
                                    "buffer": json.dumps(data).encode()})
    upload(foreign)
    expect(page.locator(".inline-msg.bad")).to_be_visible()
    assert state() == original
    with page.expect_navigation(wait_until="domcontentloaded"):
        upload(original)  # Old raw-state format.
    button("导入备份文件").wait_for()
    assert state() == original
    print("PASS foreign backup rejected and raw chemistry backup restored with identical history")

    # The pre-mode backup used one active pointer. A v3 paper may contain new chapters.
    for exam in payload["state"]["exams"]:
        exam["bankVersion"] = 2 if exam.pop("mode") == "legacy" else 3
    with page.expect_navigation(wait_until="domcontentloaded"):
        upload(payload)
    route("exam/legacy")
    expect(button("开始老题重刷（100 题）")).to_be_visible()
    route("exam")
    expect(page.locator(".q-no")).to_have_text("第 10 / 100 题")
    restored = next(e for e in state()["exams"] if e["id"] == saved["id"])
    assert restored["questionIds"] == saved["questionIds"] and restored["answers"] == saved["answers"]
    route("")
    expect(page.locator("a.card-link")).to_have_count(1)
    expect(page.locator("a.card-link")).to_contain_text("老题重刷")
    print("PASS pre-mode v2 result and v3 unfinished paper retain their history and routes")

    # Build a complete test paper from the randomly generated old exam.
    by_id = {q["id"]: q for q in bank}
    prior = next(e for e in payload["state"]["exams"] if e["id"] == legacy["id"])
    ids = prior["questionIds"]
    prior["answers"] = {qid: by_id[qid]["answer"] for qid in ids}
    for qid in ids[:5]:
        item = by_id[qid]
        prior["answers"][qid] = [next(o["key"] for o in item["options"] if o["key"] not in item["answer"])]
    prior["correctCount"] = 95
    route("data")
    with page.expect_navigation(wait_until="domcontentloaded"):
        upload(payload)
    route("")
    context.set_offline(True)
    page.locator(".round-link").filter(has_text="老题新知").click()
    grids = page.locator(".card-grid")
    expect(grids).to_have_count(2)
    rest = [q for q in bank if q["id"] in old_ids and q["id"] not in ids]
    assert len(rest) == 150
    assert grids.last.locator(".cell").all_text_contents() == [str(q["originalNumber"]) for q in rest]
    assert grids.first.locator(".cell").all_text_contents() == [str(by_id[qid]["originalNumber"]) for qid in ids[:5]]
    button("继续做未答题").click()
    submit_practice(next(o["key"] for o in rest[0]["options"] if o["key"] not in rest[0]["answer"]))
    page.reload()
    expect(page.locator(".result-title")).to_contain_text("答错")
    button("重做本题").click()
    submit_practice(rest[0]["answer"][0])
    expect(page.locator(".nav-pos")).to_have_text("2 / 150")
    page.locator(".back").click()
    expect(grids.first.locator(".cell")).to_have_count(6)
    button("重做本轮错题").click()
    expect(page.locator(".nav-pos")).to_have_text("1 / 6")
    recorded = next(e for e in state()["exams"] if e["id"] == prior["id"])
    assert list(recorded.pop("remainingAnswers")) == [rest[0]["id"]]
    assert recorded == prior
    print("PASS remaining 150, round-only mistakes, offline resume and original score preservation")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=sys.argv[2] if len(sys.argv) > 2 else None)
        context = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        check_site(context.new_page(), context, sys.argv[1].rstrip("/") + "/")
        browser.close()
