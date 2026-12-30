"""Run after npm run build && npm run preview, with Python Playwright + Chromium.
python scripts/test-double-tap.py http://localhost:4173/
Set BROWSER_CHANNEL=msedge to use installed Edge. Each test uses fresh storage.
"""
import os
import sys
import unittest
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv.pop(1).rstrip("/") + "/" if len(sys.argv) > 1 else "http://localhost:4173/"
KEY = "chemquiz.state.v1"


class DoubleTap(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(channel=os.getenv("BROWSER_CHANNEL"))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        self.p = self.browser.new_page(is_mobile=True, has_touch=True, viewport={"width": 390, "height": 800})
        self.addCleanup(self.p.close)
        self.p.set_default_timeout(10000)
        self.options = self.p.locator(".option")

    def state(self):
        return self.p.evaluate("key => JSON.parse(localStorage.getItem(key))", KEY)

    def question(self, n):
        expect(self.p.locator(".qmeta .q-no")).to_contain_text(f"第 {n} /", timeout=2500)

    def double_tap(self, option):
        # Resolve the target before both taps so layout checks do not consume the 400 ms window.
        option.scroll_into_view_if_needed()
        box = option.bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        self.p.touchscreen.tap(x, y)
        self.p.touchscreen.tap(x, y)

    def test_practice(self):
        self.p.goto(BASE + "#/practice/1")
        self.options.first.wait_for()
        qid = self.state()["practice"]["lastQuestionId"]
        wrong = self.p.locator('.option[data-key="A"]')
        self.p.locator('.option[data-key="B"]').tap()
        wrong.tap()
        self.question(1)
        expect(self.p.locator(".result")).to_be_hidden()
        self.p.wait_for_timeout(550)
        wrong.tap()
        expect(self.p.locator(".result")).to_be_hidden()
        self.question(1)
        self.p.wait_for_timeout(550)
        self.double_tap(wrong)
        self.p.wait_for_timeout(1000)
        self.question(1)
        expect(self.p.locator(".result.bad .explain")).to_be_visible()
        before = self.state()
        self.assertIn(qid, before["wrongbook"])
        self.assertEqual(before["practice"]["records"][qid]["attempts"], 1)
        self.p.reload()
        expect(self.p.locator(".result.bad")).to_be_visible()
        self.double_tap(wrong)
        self.question(1)
        self.assertEqual(self.state()["practice"]["records"][qid], before["practice"]["records"][qid])
        self.p.get_by_text("下一题 →", exact=True).tap()
        self.question(2)

    def test_new_questions_wrong_stays_until_retry_or_next(self):
        p = self.p
        p.goto(BASE + "#/drill/new/0")
        expect(p.locator(".badge.neutral")).to_have_text("原题 #251")
        wrong = p.locator(".option[data-key=A]")
        self.double_tap(wrong)
        p.wait_for_timeout(1100)
        expect(p.locator(".badge.neutral")).to_have_text("原题 #251")
        expect(p.locator(".result.bad .explain")).to_be_in_viewport()
        expect(p.locator(".answer-line .ans")).to_have_text("E")
        self.double_tap(wrong)
        self.question(1)
        p.get_by_text("重做本题", exact=True).tap()
        expect(p.locator(".result")).to_be_hidden()
        self.double_tap(p.locator(".option[data-key=E]"))
        self.question(2)
        expect(p.locator(".badge.neutral")).to_have_text("原题 #252")
        p.locator(".option[data-key=B]").tap()
        p.get_by_text("提交答案", exact=True).tap()
        p.wait_for_timeout(1100)
        self.question(2)
        expect(p.locator(".result.bad .explain")).to_be_in_viewport()
        p.get_by_text("下一题 →", exact=True).tap()
        self.question(3)

    def populate_reviews(self):
        p = self.p
        # Populate both lists from actual wrong submissions and flag actions.
        for n, key in [(1, "A"), (2, "B"), (3, "A")]:
            p.goto(BASE + f"#/practice/{n}")
            self.question(n)
            self.double_tap(p.locator(f".option[data-key={key}]"))
            p.get_by_text("标记不懂", exact=True).tap()
        return list(self.state()["wrongbook"])

    def test_resume_both_reviews(self):
        p = self.p
        ids = self.populate_reviews()

        def enter(entry, n):
            p.goto(BASE + "#/" + entry)
            p.locator(".page .primary-btn").first.tap()
            self.question(n)
            expect(p.locator(".badge.neutral")).to_have_text(f"原题 #{n}")

        enter("wrongbook", 1)
        self.double_tap(p.locator(".option[data-key=B]"))
        self.question(2)
        p.locator(".back").tap()
        p.reload()
        enter("flagged", 1)
        p.locator(".practice-nav button").last.tap()
        self.question(2)
        self.double_tap(p.locator(".option[data-key=B]"))
        expect(p.locator(".result.bad")).to_be_visible()
        p.locator(".back").tap()
        p.reload()
        enter("wrongbook", 2)
        enter("flagged", 3)
        self.double_tap(p.locator(".option[data-key=A]"))
        expect(p.locator(".result.bad")).to_be_visible()
        p.locator(".back").tap()
        enter("flagged", 1)
        self.double_tap(p.locator(".option[data-key=B]"))
        expect(p.get_by_text("移除本题", exact=True)).to_be_visible()
        p.reload()
        self.question(1)
        p.locator(".back").tap()
        expect(p.locator(".page")).to_contain_text("本轮已完成")
        p.locator(".primary-btn").first.tap()
        self.question(1)
        expect(p.locator(".badge.neutral")).not_to_have_text("原题 #1")
        rounds = self.state()["practice"]["reviews"]
        self.assertEqual(rounds["wrong"]["answered"], ids[:1])
        self.assertCountEqual(rounds["flag"]["order"], ids)
        self.assertEqual(rounds["flag"]["answered"], [])
        # Removing after a shuffle must use the on-screen ID, not the storage index.
        first = rounds["flag"]["order"][0]
        key = ["B", "A", "C"][ids.index(first)]
        self.double_tap(p.locator(f".option[data-key={key}]"))
        self.question(2)
        p.get_by_text("移除上一题", exact=True).tap()
        self.question(1)
        self.assertEqual(self.state()["archivedFlagged"], [first])
        p.locator(".back").tap()
        p.get_by_text("还是不会", exact=True).first.tap()
        p.locator(".primary-btn").first.tap()
        self.question(1)
        self.assertEqual(self.state()["practice"]["reviews"]["flag"]["order"],
                         rounds["flag"]["order"][1:] + [first])
        enter("wrongbook", 2)

    def test_wrong_round_wrap_and_shuffle(self):
        p = self.p
        ids = self.populate_reviews()
        p.goto(BASE + "#/wrongbook")
        p.locator(".primary-btn").first.tap()
        self.question(1)
        p.locator(".practice-nav button").last.tap()
        self.question(2)
        self.double_tap(p.locator(".option[data-key=B]"))
        expect(p.locator(".result.bad")).to_be_visible()
        p.locator(".practice-nav button").last.tap()
        self.question(3)
        self.double_tap(p.locator(".option[data-key=A]"))
        expect(p.get_by_text("补做未答题 →", exact=True)).to_be_visible()
        p.locator(".back").tap()
        expect(p.locator(".page")).to_contain_text("本轮已答 2 / 3")
        p.locator(".primary-btn").first.tap()
        self.question(1)
        self.double_tap(p.locator(".option[data-key=A]"))
        expect(p.locator(".result.bad")).to_be_visible()
        expect(p.locator(".review-action")).to_have_count(0)
        p.get_by_text("本轮已完成 · 返回列表", exact=True).tap()
        expect(p.locator(".page")).to_contain_text("本轮已完成")
        p.locator(".primary-btn").first.tap()
        self.question(1)
        round2 = self.state()["practice"]["reviews"]["wrong"]
        self.assertCountEqual(round2["order"], ids)
        self.assertNotEqual(round2["order"][0], ids[0])
        self.assertEqual(round2["answered"], [])
        p.reload()
        self.question(1)
        self.assertEqual(self.state()["practice"]["reviews"]["wrong"], round2)

    def review_flow(self, flagged):
        p = self.p
        ids = self.populate_reviews()
        entry = "flagged" if flagged else "wrongbook"
        archive = "archivedFlagged" if flagged else "archivedWrong"
        other = "archivedWrong" if flagged else "archivedFlagged"
        p.goto(BASE + "#/" + entry)
        p.locator(".primary-btn").first.tap()
        self.question(1)
        remove = p.get_by_text("移除上一题", exact=True)
        expect(remove).to_have_count(0)
        self.double_tap(p.locator(".option[data-key=B]"))
        self.question(2)
        expect(remove).to_be_in_viewport()
        expect(p.locator(".review-action")).to_contain_text("#1")
        p.reload()
        expect(remove).to_be_visible()
        p.locator(".option[data-key=B]").tap()
        stem = p.locator(".stem").inner_text()
        before = self.state()
        remove.tap()
        self.question(1)
        expect(p.locator(".qmeta .q-no")).to_have_text("第 1 / 2 题")
        self.assertEqual(p.locator(".stem").inner_text(), stem)
        expect(p.locator(".option.selected")).to_have_attribute("data-key", "B")
        expect(remove).to_have_count(0)
        after = self.state()
        self.assertEqual(after[archive], ids[:1])
        self.assertEqual(after[other], [])
        self.assertEqual(after["wrongbook"], before["wrongbook"])
        self.assertEqual(after["practice"]["records"][ids[0]]["flagged"], not flagged)
        p.get_by_text("提交答案", exact=True).tap()
        expect(p.locator(".result.bad")).to_be_visible()
        expect(p.locator(".review-action button")).to_have_count(0)
        expect(p.get_by_text("已标记不懂（点此取消）", exact=True)).to_have_count(0)
        p.get_by_text("重做本题", exact=True).tap()
        p.locator(".option[data-key=A]").tap()
        p.get_by_text("提交答案", exact=True).tap()
        self.question(2)
        expect(p.locator(".review-action")).to_contain_text("#2")
        remove.tap()
        expect(p.locator(".qmeta .q-no")).to_have_text("第 1 / 1 题")
        p.reload()
        expect(p.locator(".qmeta .q-no")).to_have_text("第 1 / 1 题")
        self.double_tap(p.locator(".option[data-key=A]"))
        expect(p.locator(".result.bad")).to_be_visible()
        expect(p.get_by_text("移除本题", exact=True)).to_have_count(0)
        p.get_by_text("重做本题", exact=True).tap()
        self.double_tap(p.locator(".option[data-key=C]"))
        p.get_by_text("移除本题", exact=True).tap()
        expect(p.locator(".empty")).to_be_visible()
        self.assertEqual(self.state()[archive], ids)
        self.assertEqual(self.state()[other], [])
        self.assertEqual(self.state()["practice"]["records"][ids[1]]["attempts"], 3)
        p.get_by_text("还是不会", exact=True).first.tap()
        expect(p.locator(".primary-btn").first).to_contain_text("1 题")
        self.assertEqual(len(self.state()[archive]), 2)

    def test_wrong_review_removal(self):
        self.review_flow(False)

    def test_flag_review_removal(self):
        self.review_flow(True)

    def test_independent_papers(self):
        p = self.p
        p.on("dialog", lambda d: d.accept())
        # A fixed Math.random must not force the same exam every time.
        p.add_init_script("Math.random = () => 0.25")
        papers = []
        for _ in range(3):
            p.goto(BASE + "#/exam")
            p.get_by_role("button", name="开始").first.tap()
            self.question(1)
            ids = self.state()["exams"][-1]["questionIds"]
            self.assertEqual(len(ids), 100)
            self.assertEqual(len(set(ids)), len(ids))
            self.assertNotIn(ids, papers)
            papers.append(ids)
            self.options.first.tap()
            p.reload()
            self.question(1)
            saved = self.state()["exams"][-1]
            self.assertEqual(saved["questionIds"], ids)
            self.assertIn(ids[0], saved["answers"])
            p.get_by_text("交卷", exact=True).tap()
            expect(p.locator(".score-num")).to_be_visible()
            self.assertNotIn("undefined", p.locator("body").inner_text())
        self.assertEqual([e["questionIds"] for e in self.state()["exams"]], papers)

    def test_exam(self, path="#/exam"):
        self.p.goto(BASE + path)
        self.p.get_by_role("button", name="开始").first.tap()
        self.options.first.tap()
        self.options.nth(1).tap()
        self.question(1)
        key = self.options.nth(1).get_attribute("data-key")
        self.p.wait_for_timeout(550)
        self.options.nth(1).tap()
        self.question(1)
        self.p.wait_for_timeout(550)
        self.double_tap(self.options.nth(1))
        self.question(2)
        self.p.reload()
        self.options.first.wait_for()
        self.question(2)
        exam = self.state()["exams"][0]
        self.assertEqual(exam["answers"], {exam["questionIds"][0]: [key]})
        self.assertEqual(self.p.locator(".option.correct,.option.wrong,.option.selected").count(), 0)
        expect(self.p.locator(".result,.answer-line,.explain")).to_have_count(0)
        self.p.get_by_text("答题卡", exact=True).first.tap()
        expect(self.p.locator(".cell.answered")).to_have_count(1)
        self.p.locator(".cell").last.tap()
        self.double_tap(self.options.first)
        self.question(exam["total"])
        saved = self.state()["exams"][0]
        self.assertIsNone(saved["submittedAt"])
        self.assertEqual(len(saved["answers"]), 2)

    def test_known_progress(self):
        p = self.p
        p.goto(BASE + "#/practice/1")
        self.question(1)
        self.double_tap(p.locator(".option[data-key=B]"))
        self.question(2)
        data = self.state()
        template = next(iter(data["practice"]["records"].values()))
        qs = p.evaluate("async () => (await (await fetch('questions/chem-bank.json')).json()).questions")
        missing = {251, 252, 253, 254, 351, 352, 353, 354, 355, 356, 500}
        data["practice"]["records"] = {
            q["id"]: dict(template, questionId=q["id"], lastAnswer=q["answer"])
            for q in qs if q["originalNumber"] not in missing
        }
        def load():
            p.evaluate("([k,v])=>localStorage.setItem(k, JSON.stringify(v))", [KEY, data])
            p.goto(BASE + "#/")
            p.reload()
            p.locator(".foot").wait_for()

        counts = p.locator(".progress-head .strong")
        load()
        expect(counts).to_have_text(["489 / 500", "100 / 100", "100 / 100", "50 / 50",
                                     "96 / 100", "94 / 100", "49 / 50"])
        data["practice"]["newKnown"] = [qs[n-1]["id"] for n in sorted(missing)]
        load()
        expect(counts).to_have_text(["500 / 500", "100 / 100", "100 / 100", "50 / 50",
                                     "100 / 100", "100 / 100", "50 / 50"])
        expect(p.locator(".progress-wrap").first).to_contain_text("已会 11 题")
        self.assertEqual(p.locator(".progress-wrap .bar-fill").evaluate_all(
            "bars => bars.map(b=>b.style.width)"), ["100%"] * 7)
        self.assertEqual(self.state()["practice"], data["practice"])
        p.goto(BASE + "#/stats")
        expect(p.locator(".card-value").first).to_have_text("500/500")
        expect(p.locator(".cards")).to_contain_text("答对 489/489 次")
        p.goto(BASE + "#/data")
        expect(p.locator(".card-value").first).to_have_text("500")
        data["practice"]["newKnown"].pop()
        load()
        expect(counts.first).to_have_text("499 / 500")
        p.get_by_text("查看剩余 1 题", exact=True).tap()
        p.locator(".progress-wrap .cell").tap()
        self.question(500)

    def test_known_and_recall(self):
        p = self.p
        p.goto(BASE + "#/drill/new/7")
        expect(p.locator(".badge")).to_have_text("原题 #258")
        before = self.state()["practice"]["records"]
        self.options.first.tap()
        p.locator(".known-btn").tap()
        expect(p.locator(".badge")).to_have_text("原题 #259")
        p.reload()
        p.get_by_text("← 上一题", exact=True).tap()
        expect(p.locator(".badge")).to_have_text("原题 #257")
        self.assertEqual(self.state()["practice"]["records"], before)
        p.goto(BASE + "#/drill/quick/0")
        p.locator(".recall-jump summary").tap()
        p.get_by_role("button", name="258", exact=True).tap()
        expect(p.locator(".badge.neutral")).to_have_text("原题 #258")
        feedback = p.locator(".mnemonic, .option.correct, .option.wrong, .result .answer-line, .result .explain")
        expect(feedback).to_have_count(0)
        p.locator(".option[data-key=A]").tap()
        p.get_by_text("提交答案", exact=True).tap()
        expect(p.locator(".result-title")).to_contain_text("答错")
        expect(p.locator(".mnemonic")).to_contain_text("331")
        expect(p.locator(".result .explain")).to_contain_text("331.73")
        expect(p.locator(".option.correct")).to_have_attribute("data-key", "C")
        p.get_by_text("重做本题", exact=True).tap()
        expect(feedback).to_have_count(0)
        expect(p.locator(".option.selected")).to_have_count(0)
        p.goto(BASE + "#/drill/known")
        p.get_by_text("258", exact=True).tap()
        expect(p.locator(".badge")).to_have_text("原题 #258")
        self.assertEqual(self.state()["practice"]["newKnown"], [])

    def test_recall_correct_advances_wrong_stays(self):
        p = self.p
        p.goto(BASE + "#/drill/quick/0/66776")
        expect(p.locator(".badge.neutral")).to_have_text("原题 #433")

        def double(key):
            option = p.locator(f".option[data-key={key}]")
            self.double_tap(option)

        double("A")
        p.wait_for_timeout(1000)
        self.question(1)
        expect(p.locator(".mnemonic sup").last).to_have_text("8")
        expect(p.locator(".answer-line .ans")).to_have_text("D")
        expect(p.locator(".result .explain")).to_be_visible()
        double("A")
        self.question(1)
        self.assertEqual(self.state()["practice"]["records"]["CHEM-3B-083"]["attempts"], 1)
        p.get_by_text("重做本题", exact=True).tap()
        expect(p.locator(".mnemonic")).to_have_count(0)
        double("D")
        self.question(2)
        self.assertEqual(self.state()["practice"]["records"]["CHEM-3B-083"]["correctCount"], 1)
        expect(p.locator(".badge.neutral")).to_have_text("原题 #487")
        p.locator(".option[data-key=E]").tap()
        p.get_by_text("提交答案", exact=True).tap()
        self.question(3)
        expect(p.locator(".mnemonic,.explain")).to_have_count(0)
        p.goto(BASE + "#/drill/quick/44/66776")
        self.question(45)
        double("A")
        expect(p.locator(".result-title")).to_contain_text("答对")
        p.wait_for_timeout(600)
        self.question(45)
        expect(p.locator(".mnemonic,.explain")).to_have_count(0)

    def test_recall_405_exponent(self):
        p = self.p
        p.goto(BASE + "#/drill/quick/0")
        p.locator(".recall-jump summary").tap()
        p.get_by_role("button", name="405", exact=True).tap()
        expect(p.locator(".badge.neutral")).to_have_text("原题 #405")
        power = p.locator(".stem .power")
        expect(power.locator("sup")).to_have_text("-4")
        expect(p.locator(".option sup")).to_have_text(["-5", "-3", "-3", "-3"])
        expect(p.locator(".mnemonic,.answer-line,.explain")).to_have_count(0)
        for width in [320, 360, 390, 412]:
            p.set_viewport_size({"width": width, "height": 810})
            self.assertTrue(power.evaluate("""el => {
                const rect = el.getBoundingClientRect(), exp = el.querySelector('sup').getBoundingClientRect();
                return el.getClientRects().length === 1 && exp.width > 0 && exp.height > 0 &&
                       exp.right <= innerWidth && exp.bottom < rect.bottom && rect.left >= 0;
            }"""))
        self.double_tap(p.locator(".option[data-key=E]"))
        expect(p.locator(".result.bad .answer-line .ans")).to_have_text("D")
        expect(p.locator(".explain .power sup")).to_have_text(["-4", "-3"])
        expect(p.locator(".zh-stem .power sup")).to_have_text("-4")
        expect(p.locator(".mnemonic .power sup")).to_have_text("-3")
        p.wait_for_timeout(650)
        expect(p.locator(".badge.neutral")).to_have_text("原题 #405")

    def test_recall_249(self):
        p = self.p
        p.goto(BASE + "#/drill/quick/17/66776")
        expect(p.locator(".badge.neutral")).to_have_text("原题 #249")
        expect(p.locator(".mnemonic,.answer-line")).to_have_count(0)
        expect(p.locator(".option[data-key=A] sup")).to_have_text("24")
        expect(p.locator(".option[data-key=D] sup")).to_have_text("23")
        self.double_tap(p.locator(".option[data-key=D]"))
        p.wait_for_timeout(1000)
        self.question(18)
        expect(p.locator(".answer-line .ans")).to_have_text("A")
        expect(p.locator(".mnemonic .power sup")).to_have_text("24")
        p.get_by_text("重做本题", exact=True).tap()
        expect(p.locator(".mnemonic,.answer-line")).to_have_count(0)
        self.double_tap(p.locator(".option[data-key=A]"))
        self.question(19)

    def test_recall_shuffle(self):
        p = self.p
        p.goto(BASE)
        actions = p.locator(".main-actions")
        expect(actions).to_contain_text("直接刷透")
        for title in ["新题开刷", "老题重刷", "剩余老题"]:
            expect(actions).not_to_contain_text(title)
        p.get_by_text("直接刷透", exact=True).tap()
        self.question(1)
        cells = p.locator(".recall-jump .cell")
        expect(cells).to_have_count(45)
        order = cells.all_text_contents()
        self.assertEqual(len(set(order)), 45)
        self.assertTrue({"264", "265", "266"}.isdisjoint(order))
        self.assertTrue({"487", "249", "183", "225", "138", "139", "200", "45", "247", "195"}.issubset(order))
        p.locator(".practice-nav button").last.tap()
        self.question(2)
        p.reload()
        expect(p.locator(".badge.neutral")).to_have_text("原题 #" + order[1])
        p.locator(".back").tap()
        p.get_by_text("直接刷透", exact=True).tap()
        self.question(2)
        self.assertEqual(cells.all_text_contents(), order)
        self.assertEqual(self.state()["practice"]["records"], {})
        # A wrong submission counts once. Leaving at the end must wrap to skipped questions.
        p.locator(".recall-jump summary").tap()
        cells.last.tap()
        self.question(45)
        self.double_tap(self.options.first)
        expect(p.locator(".result-title")).to_be_visible()
        expect(p.get_by_text("补做未答题 →", exact=True)).to_be_visible()
        p.locator(".back").tap()
        expect(actions).to_contain_text("本轮已答 1 / 45")
        p.reload()
        p.get_by_text("直接刷透", exact=True).tap()
        self.question(1)
        self.assertEqual(cells.all_text_contents(), order)

    def test_self_score(self):
        p = self.p
        p.goto(BASE + "#/exam")
        p.get_by_role("button", name="开始").first.tap()
        self.options.first.tap()
        p.locator(".known-btn").tap()
        self.question(2)
        p.reload()
        self.question(2)
        p.get_by_text("答题卡", exact=True).first.tap()
        p.locator(".cell.self-mark").tap()
        p.get_by_text("撤销已会", exact=True).tap()
        expect(p.locator(".option.selected")).to_have_count(1)
        p.locator(".known-btn").tap()
        self.question(2)
        p.get_by_text("答题卡", exact=True).first.tap()
        p.locator(".cell").last.tap()
        p.locator(".known-btn").tap()
        self.question(100)
        self.assertIsNone(self.state()["exams"][0]["submittedAt"])
        p.on("dialog", lambda d: d.accept())
        p.locator(".submit-exam").tap()
        expect(p.locator(".score-num")).to_have_text("2 / 100")
        expect(p.locator(".score-card")).to_contain_text("实答得分 0 · 自评 2 题")
        expect(p.locator(".review-item.ok")).to_have_count(2)
        expect(p.locator(".drill-btn").first).to_contain_text("98 题")
        self.assertEqual(len(self.state()["exams"][0]["answers"]), 1)

    def test_legacy(self):
        self.test_exam("#/exam/legacy")


if __name__ == "__main__":
    unittest.main()
