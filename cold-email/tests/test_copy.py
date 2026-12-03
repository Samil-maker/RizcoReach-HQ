"""The email copy: names, templates, the house style checks."""
import itertools
import re

import pytest

from outreach import config, names, templates

S = config.Settings(whatsapp="0501234567")


@pytest.mark.parametrize("raw,clean", [
    ("AL NOOR BEAUTY SALON L.L.C", "Al Noor Beauty Salon"),
    ("Dr. Smile Dental Clinic - Best Dentist in Dubai", "Dr. Smile Dental Clinic"),
    ("Glossy PPF | Ceramic Coating | Dubai", "Glossy PPF"),
    ("Gloss Garage Dubai", "Gloss Garage"),
    ("Glossy Dubai", "Glossy Dubai"),
    ("Al-Noor Cafe", "Al Noor Cafe"),
    ("✨ Lash Lounge ✨", "Lash Lounge"),
    ("the coffee spot", "The Coffee Spot"),
    ("JBR BURGER CO FZ LLC", "JBR Burger Co"),
])
def test_clean_business(raw, clean):
    assert names.clean_business(raw) == clean


@pytest.mark.parametrize("raw,first", [
    ("Ahmed Khan", "Ahmed"), ("MARIA", "Maria"), ("info", ""), ("Dr Sara Ali", "Dr Sara"), ("Mr. John Smith", "John"),
    ("", ""), ("Sales Team", ""), ("jean-luc", "Jean"), ("0501234567", ""),
])
def test_first_name(raw, first):
    assert names.clean_first_name(raw) == first


def test_whatsapp_format_has_no_dashes():
    assert names.format_whatsapp("050-123-4567") == "+971 50 123 4567"
    assert names.format_whatsapp("+971 56 846 1835") == "+971 56 846 1835"
    assert names.format_whatsapp("00971501234567") == "+971 50 123 4567"


def test_city_words():
    assert names.city_words("Al Barsha") == ("Dubai", "Dubai")
    assert names.city_words("Khalifa City") == ("the UAE", "UAE")
    assert names.clean_area("", "Shop 4, Al Barsha 1, Dubai") == "Al Barsha"


FIRST_PERSON = re.compile(r"\bI\b|\bI'(m|ve|ll|d)\b")


def lead(segment, first="", area="", business="Glossy PPF", obs="The site still says 2017 at the bottom", source="", ig=""):
    return {"segment": segment, "business": business, "first_name": first, "area": area, "observation": obs,
            "source": source, "instagram": ig, "address": ""}


CASES = list(itertools.product("ABC", "AB", ["", "Ahmed"], ["", "Jumeirah Lake Towers"],
                               ["Glossy PPF", "Al Noor Beauty Salon And Spa"]))


@pytest.mark.parametrize("seg,variant,first,area,business", CASES)
def test_every_first_email_passes_the_house_style(seg, variant, first, area, business):
    subject, body, full = templates.first_email(lead(seg, first, area, business), variant, S)
    problems, _ = templates.lint(subject, body, full, 0)
    assert problems == []
    assert templates.word_count(body) < 80
    assert 2 <= len(subject.split()) <= 4
    assert full.endswith(templates.OPT_OUT)
    assert "Samil\nRizcoReach\nWhatsApp +971 50 123 4567" in full
    assert ("749 AED" in body) == (variant == "A")
    assert "480" not in body and "After that" not in body          # the monthly price is only in your replies
    assert "We also" in body and "SEO" in body and "Google Maps" in body   # SEO and management, in both versions
    assert not FIRST_PERSON.search(full)                           # "we", like a proper business
    assert body.startswith("Hi %s\n" % (first or "there"))


def test_missing_area_reads_naturally():
    _, body, _ = templates.first_email(lead("A", area=""), "A", S)
    assert "Saw Glossy PPF just opened. Congrats on the launch" in body
    _, body, _ = templates.first_email(lead("A", area="Al Quoz"), "A", S)
    assert "just opened in Al Quoz. Congrats" in body


def test_found_on_and_city():
    _, body, _ = templates.first_email(lead("B", source="Instagram"), "A", S)
    assert "Just the Instagram page" in body
    _, body, _ = templates.first_email(lead("B", source="google maps", area="Abu Dhabi"), "A", S)
    assert "Just the Google Maps page" in body and "UAE businesses" in body


def test_follow_ups():
    b1, f1 = templates.follow_up(lead("B"), 1, S)
    assert b1.startswith("Hi there just bringing this back up")
    b2, f2 = templates.follow_up(lead("B", first="Sara"), 2, S)
    assert b2.startswith("Hi Sara had another thought. If it helps we can")
    b2, _ = templates.follow_up(lead("B"), 2, S)
    assert b2.startswith("Hi there had another thought. If it helps")
    for b, f in ((b1, f1), (b2, f2)):
        assert templates.lint("Re: Glossy PPF website", b, f, 1)[0] == []
        assert not FIRST_PERSON.search(f)


def test_lint_catches_problems():
    problems, _ = templates.lint("Quick question about your amazing website today", "Hi there - great site; really", "x", 0)
    assert any("dash" in p for p in problems)
    assert any("semicolon" in p for p in problems)
    assert any("subject" in p for p in problems)
    assert any("opt out" in p for p in problems)
    full = "Hi there\n\nSee www.example.com\n\n" + templates.OPT_OUT
    assert any("link" in p for p in templates.lint("Glossy website", "Hi there See www.example.com", full, 0)[0])
    assert any("Re:" in p for p in templates.lint("Re: Glossy website", "Hi there", "Hi\n\n" + templates.OPT_OUT, 0)[0])


def test_drafts():
    d = templates.draft_reply("interested", lead("B", first="Ali"), "Yes please send", S)
    assert d.startswith("Thanks Ali. Here are some sites we've built: https://drive.google.com/")
    assert "+971 50 123 4567" in d and "480" not in d
    d = templates.draft_reply("question", lead("B"), "How much is it and do you do updates later?", S)
    assert "749 AED" in d and "SEO and management plan is 480 AED a month" in d and "Google Maps updates" in d
    d = templates.draft_reply("question", lead("B"), "Who are you?", S)
    assert "[A line about you and RizcoReach]" in d
    assert templates.draft_reply("not_now", lead("B"), "later", S) is None
    for cls, text in (("interested", "yes"), ("question", "how much and how long?")):
        assert not templates._DASH.search(templates._URL.sub(" ", templates.draft_reply(cls, lead("C"), text, S)))


def test_found_on_never_names_a_page_we_did_not_see():
    assert names.found_on("Facebook and Instagram", "") == "Facebook"        # Lead Hunter Ad Library lead
    assert names.found_on("Facebook and Instagram", "glossyppf") == "Instagram"
    assert names.found_on("Google Maps", "glossyppf") == "Google Maps"
    assert names.found_on("Instagram", "") == "Instagram"
    assert names.found_on("", "") == "Google Maps"


def test_no_cold_email_carries_a_link():
    """People don't click links from strangers: the work goes inside the reply when they ask (portfolio.py)."""
    from outreach import schedule

    for seg in "ABC":
        subject, b, f = templates.first_email(lead(seg), "A", S)
        assert "http" not in f and templates.lint(subject, b, f, 0)[0] == []
    for step in sorted(schedule.FOLLOW_UP_DAYS):
        body, full = templates.follow_up(lead("B"), step, S)
        assert "http" not in full and "drive.google" not in full
    body, _ = templates.follow_up(lead("B"), 1, S)
    assert body == ("Hi there just bringing this back up in case it got buried. Happy to send over a few websites we've "
                    "built so you can see the style. Just reply yes")


def test_prices_come_from_settings():
    s = config.Settings(whatsapp="0501234567", website_price=1950, care_price=600)
    _, body, _ = templates.first_email(lead("B"), "A", s)
    assert "for 1,950 AED" in body and "600" not in body
    d = templates.draft_reply("question", lead("B"), "how much, and do you do SEO after?", s)
    assert "1,950 AED" in d and "600 AED a month" in d
    env_s = config.load_settings({"WHATSAPP_NUMBER": "1", "WEBSITE_PRICE": "2,000", "CARE_PLAN_PRICE": "450"})
    assert env_s.website_price == 2000 and env_s.care_price == 450


def test_meta_ads_emails_follow_the_script_pain_qualified_leads_guarantee_and_a_call():
    s = config.Settings(whatsapp="0501234567")

    def ads(niche, business="Glow", seg="N"):
        return {"segment": seg, "campaign": "ads", "business": business, "niche": niche, "first_name": "", "area": "",
                "observation": "", "source": "", "instagram": "", "address": ""}
    for niche in ("Dental clinics", "Interior designers", "Gyms"):
        for seg in "NGR":
            subject, body, full = templates.first_email(ads(niche, seg=seg), "A", s)
            assert "Glow" in body.splitlines()[2], "the first line is about them"
            assert "job seekers and suppliers instead of real customers" in body            # the pain
            assert "our team calls every lead first and only passes on the ones ready to book" in body
            assert "No setup fee and one flat monthly rate of 850 AED. No qualified lead in 14 days? Full refund" in body
            assert "free" not in full.lower() and "Nothing upfront" not in full
            prose = body.replace(s.meeting_link, " ").replace(s.form_link, " ")
            assert templates.lint(subject, body, full, 0)[0] == [] and templates.word_count(prose) < 80
            # Book a call first (more meetings), the form second, then a question.
            assert body.index("https://calendly.com/rizcoreachhq/30min") < body.index("https://www.rizcoreach.ae/contact")
            assert body.rstrip().endswith("Which works better?")
    # Any other link in a first email is still refused.
    assert any("link" in p for p in templates.lint("Glow enquiries", "Hi there See https://other.example/x", "Hi there See https://other.example/x\n\n" + templates.OPT_OUT, 0)[0])
    b = templates.first_email(ads("Dental clinics"), "B", s)[1]
    assert "AED" not in b and "No setup fee and one flat monthly rate. No qualified lead in 14 days? Full refund" in b  # B has no price
    d = templates.draft_reply("interested", ads("Gyms"), "yes", s)
    assert "There's no setup fee, just 850 AED a month and if you don't get a qualified lead in the first 14 days we refund our fee in full." in d
    assert d.index("calendly.com") < d.index("rizcoreach.ae/contact") < d.index("WhatsApp us")
    q = templates.draft_reply("question", ads("Gyms"), "how much is it?", s)
    assert "There's no setup fee, just 850 AED a month" in q
    # Your own numbers: a setup fee, a different price, no guarantee.
    env_s = config.load_settings({"WHATSAPP_NUMBER": "1", "ADS_SETUP_PRICE": "1,200", "ADS_MONTHLY_PRICE": "900", "ADS_GUARANTEE_DAYS": "0"})
    assert (env_s.ads_setup_price, env_s.ads_monthly_price, env_s.ads_guarantee_days) == (1200, 900, 0)
    body = templates.first_email(ads("Gyms"), "A", env_s)[1]
    assert "A 1,200 AED setup fee and one flat monthly rate of 900 AED. Stop any time" in body and "refund" not in body
    assert config.load_settings({"WHATSAPP_NUMBER": "1", "ADS_SETUP_PRICE": "0"}).ads_setup_price == 0


def test_the_plan_line_shortens_before_dropping_the_area():
    _, body, _ = templates.first_email(lead("A", first="Sara", area="Al Quoz"), "A", S)
    assert "just opened in Al Quoz" in body and "SEO" in body and templates.word_count(body) < 80
    _, body, _ = templates.first_email(lead("B"), "A", S)
    assert "Google Maps updates, edits, fixes and any changes you need" in body  # room for the full line


def test_the_new_wording_reads_like_a_business():
    _, body, full = templates.first_email(lead("B", area="Al Quoz"), "A", S)
    assert "We came across Glossy PPF and couldn't find a website" in body
    assert "We also offer SEO and management. That includes Google Maps updates, edits, fixes and any changes you need" in body
    assert body.endswith("Want me to show you what your website could look like?")
    assert templates.first_email(lead("A"), "A", S)[1].endswith("Want me to send you a few examples?")
    assert full.endswith("Not relevant? Just reply no and we won't email again")
    for seg in "NG":  # Meta ads emails too
        ads = dict(lead(seg), campaign="ads", niche="")
        assert not FIRST_PERSON.search(templates.first_email(ads, "A", S)[2])
        assert not FIRST_PERSON.search(templates.follow_up(ads, 2, S)[1])


def test_leads_saved_with_the_old_wording_are_brought_up_to_date():
    for old, new in (("It took about 7 seconds to load when I opened it", "when we opened it"),
                     ("It wasn't loading when I tried to open it", "when we tried to open it"),
                     ("I couldn't see an easy way to call or book from the homepage", "We couldn't see an easy way"),
                     ("I think a fresh modern version could bring you a lot more enquiries", "We think a fresh")):
        _, body, _ = templates.first_email(lead("C", obs=old), "A", S)
        assert new in body and not FIRST_PERSON.search(body)
