"""Every word we send. Edit the copy here.

Template rules
  {name}        is filled in from the lead (see lead_vars below)
  [[ ... ]]     an optional piece: dropped when any {name} inside it is empty,
                so "opened[[ in {area}]]." reads "opened." when we don't know the area
  [like this]   single brackets are left as they are (used in reply drafts for bits you fill in)

House style: plain text, under 80 words, one idea, one easy question at the end, minimal commas,
no semicolons, no dashes of any kind. lint() checks every email before it is sent.
"""
from __future__ import annotations

import re
from datetime import datetime
from typing import Dict, List, Optional, Tuple

from . import config, names
from .config import Settings

SUBJECT = "{subject_business} website"

# Website emails, on Alex Hormozi's cold outreach principles (like the Meta ads ones): a first line about their
# business, the pain (people who can't find you online call someone else), the outcome, the risk taken away (nothing
# upfront, you only pay once you're happy), then one easy step: book a call first, or the form. Under 80 words.
# Version A states the website price, version B the same offer without numbers. SEO and management (PLAN_LINE) are
# stacked on the offer (more value for the same yes), the full line or a shorter one, whichever fits.
PLAN_LINE = (
    "We also offer SEO and management. That includes Google Maps updates, edits, fixes and any changes you need",
    "We also handle SEO, Google Maps and any changes you need",
    "We also do SEO and Google Maps",
)
WEB_ASK = "Book a call here {meeting_link}\n\nOr fill in this form and we'll call you {form_link}\n\nWhich works better?"
WEB_OFFER = {
    "A": "{price} AED and nothing upfront. You only pay if you're happy with it",
    "B": "One fixed price and nothing upfront. You only pay if you're happy with it",
}

FIRST_EMAIL: Dict[Tuple[str, str], str] = {}
for _v, _offer in WEB_OFFER.items():
    FIRST_EMAIL[("A", _v)] = ("Hi {greeting_name}\n\nSaw {business} just opened[[ in {area}]]. Congrats on the launch\n\n"
                              "People look you up before they visit. No website and many go somewhere else\n\n"
                              "We build websites that turn those searches into bookings. " + _offer + "\n\n{plan}\n\n" + WEB_ASK)
    FIRST_EMAIL[("B", _v)] = ("Hi {greeting_name}\n\nCouldn't find a website for {business}. Just the {found_on} page\n\n"
                              "Most people look you up first. No website and many call someone else\n\n"
                              "We build websites that turn those visits into calls. " + _offer + "\n\n{plan}\n\n" + WEB_ASK)
    FIRST_EMAIL[("C", _v)] = ("Hi {greeting_name}\n\nHad a look at the {business} website. {observation}\n\n"
                              "That's where customers decide to call you or someone else\n\n"
                              "We redesign websites so more visitors get in touch. " + _offer + "\n\n{plan}\n\n" + WEB_ASK)

# Meta ads campaign, built on Alex Hormozi's cold outreach principles and your own WhatsApp script:
#   1. A first line about them (their business, no ads running), so it reads like it was written for them.
#   2. A pain they already know: ads that bring job seekers and suppliers instead of customers.
#   3. The value equation: the outcome they want (people ready to book), a high likelihood (our team calls every
#      lead first), little effort or wait for them (we do the calling), and no risk (the guarantee).
#   4. One easy next step: book a call first (more meetings), or the form. Short plain sentences, under 80 words.
# Price: no setup fee unless ADS_SETUP_PRICE says so, one flat monthly rate (ADS_MONTHLY_PRICE), and the fee back if
# there's no qualified lead in the first ADS_GUARANTEE_DAYS days. Version A states the price, version B doesn't.
ADS_SUBJECT = "{subject_business} enquiries"
# Your script: where we found them (and that they run no ads, when the Ad Library showed none), the pain (agencies
# pass on every form fill and many are job seekers or suppliers), what our appointment setters do about it, and an
# easy yes. The PS, under the signature, gives the two quick ways in: book a call, or the form. No price in the cold
# email: that comes in your reply when they ask. Up to 100 words (MAX_WORDS), the PS not counted.
ADS_OPEN = {
    "N": "We came across {business}[[ in {area}]] and noticed you're not running any Facebook or Instagram ads",
    "R": "We came across {business}[[ in {area}]] and had a quick question about Facebook and Instagram ads",
    "G": "We came across {business}[[ in {area}]] and had a quick question about Facebook and Instagram ads",
}
ADS_PAIN = ("Most agencies just pass on every lead that fills a form and a lot of them aren't serious. Just job seekers or "
            "suppliers wasting your time")
ADS_FIX = ("Our appointment setters personally call or WhatsApp each of your leads to check they're genuine and "
           "interested. Once we know they're ready for a quick consultation we send them over, so you only speak to "
           "real customers")
ADS_ASK_ONE = "Want me to send you a quick explanation of how it all works?"
ADS_PS_LINKS = ("If you'd like to talk sooner you can book a call at a time that suits you directly here {meeting_link}\n\n"
                "Or fill out the form at {form_link} and one of our team members will reach out to you within 24 hours")
ADS_PS = {"A": "PS " + ADS_PS_LINKS, "B": "PS " + ADS_PS_LINKS}
ADS_LINKS = "Book a call here {meeting_link} or fill in this form and our team will contact you {form_link}"
for _seg, _open in ADS_OPEN.items():
    for _v in "AB":
        FIRST_EMAIL[(_seg, _v)] = "Hi {greeting_name}\n\n%s\n\n%s\n\n%s\n\n%s" % (_open, ADS_PAIN, ADS_FIX, ADS_ASK_ONE)
MAX_WORDS = {"ads": 100}   # every other first email stays under 80

# Each follow up a different angle (Hormozi: keep adding value, never "just following up" twice).
ADS_FOLLOW_UP = {
    # day 3: the risk reversal
    1: "Hi {greeting_name} bringing this back up in case it got buried. You only hear from people ready to book and "
       "{ads_guarantee_lower}. " + ADS_LINKS + ".",
    # day 7: the pain, and speed
    2: "Hi {greeting_name} one more thought. Leads from ads go cold within hours and most agencies just forward them. "
       "Our team calls each one straight away so you only talk to people who want to book. Want to see how it would "
       "work for {business}?",
    # day 14: the effort they don't have to make
    3: "Hi {greeting_name} just checking in. We handle the ads and the calls for {business}. You just take the "
       "bookings. " + ADS_LINKS + ".",
    # day 30: an easy yes or no
    4: "Hi {greeting_name} we know things get busy so we'll keep this one short. Are more customers for {business} "
       "something you're focused on in the next few months? A quick yes or not yet is perfect",
    # day 60: the whole offer again
    5: "Hi {greeting_name} checking in from RizcoReach. {ads_offer_sentence} {ads_guarantee}. " + ADS_LINKS + ".",
    # day 90: the last one
    6: "Hi {greeting_name} we haven't heard back so this is our last email for now. If more customers for "
       "{business} ever become a priority just reply here and we'll pick it up from there. Wishing you all the best",
}
ADS_HOW = ("We set up and run Facebook and Instagram ads for {business}. Our team calls or WhatsApps every lead to "
           "check they're genuine and ready to book, and only those get passed to you on WhatsApp or email, whichever "
           "you prefer.")
ADS_DRAFT_INTERESTED = ("Thanks[[ {first_name}]]. Here's how it works in short. " + ADS_HOW + " {ads_price_line}"
                        "\n\n[What's included and how soon the first leads come in]\n\nThe quickest way to get started "
                        "is a short call. You can book it here {meeting_link}\n\nOr fill in this form and we'll call you "
                        "{form_link}\n\nOr WhatsApp us on {whatsapp}")
ADS_QUESTION_ANSWERS = [
    (r"how much|price|cost|charge|fee|rate|budget|\baed\b|pay|expensive|cheap",
     "{ads_price_line} [Plus the ad budget they'd spend on Meta]"),
    (r"result|how many|guarantee|leads|enquir|inquir|customers|bookings|work for",
     "[What results to expect and how soon, without promising numbers you can't back up]"),
    (r"how long|when|start|timeline|setup|set up",
     "[How long setup takes before the first enquiries come in]"),
    (r"screen|qualif|genuine|fake|spam|quality|job seeker|supplier",
     "Our appointment setters call or WhatsApp every enquiry first to check they're genuine and interested, so only qualified people reach you."),
    (r"who are you|company|based|where|legit|examples|clients|portfolio",
     "[A line about you and RizcoReach]"),
]


# Elheen campaign: the booking system, for service businesses. Sent from its own inbox and signed Elheen, never
# mixed into a RizcoReach email. One segment (K). Version A names the problem (bookings coming in from everywhere),
# version B asks how they handle bookings today. No price and no features we haven't confirmed: those go in your reply.
BOOKING_SUBJECT = "{subject_business} bookings"
# Elheen, on the same principles: a first line about their business, the pain (bookings that slip through WhatsApp,
# calls and Instagram are customers who book somewhere else), the outcome (every booking in one place, none missed),
# then where to see it: the Elheen website (ELHEEN_LINK). No guarantee is promised until you set one.
BOOKING_PAIN = ("When bookings come in on WhatsApp, calls and Instagram at once a few always slip through. Each one is a "
                "customer who books somewhere else")
FIRST_EMAIL[("K", "A")] = ("Hi {greeting_name}\n\nQuick question about how {business}[[ in {area}]] takes bookings\n\n"
                          + BOOKING_PAIN + "\n\n{brand} puts every booking and enquiry in one place so none get missed\n\n"
                          "See how it works at {elheen_link}\n\nWant a quick walkthrough for {business}?")
FIRST_EMAIL[("K", "B")] = ("Hi {greeting_name}\n\nWe came across {business}[[ in {area}]] and wanted to ask how you keep track of "
                          "bookings\n\n" + BOOKING_PAIN + "\n\n{brand} brings every booking and enquiry into one simple "
                          "place, built for service businesses in the UAE\n\nSee how it works at {elheen_link}\n\n"
                          "Would a quick walkthrough help?")
BOOKING_FOLLOW_UP = {
    # day 3: the outcome
    1: "Hi {greeting_name} bringing this back up in case it got buried. {brand} keeps every booking for {business} in "
       "one place so none slip through. See how it works at {elheen_link}",
    # day 7: the pain
    2: "Hi {greeting_name} one more thought. A missed WhatsApp message on a busy day is usually a booking that went to "
       "someone else. {brand} makes sure every one gets answered. Want me to show you how?",
    # day 14: the effort
    3: "Hi {greeting_name} just checking in. If keeping track of bookings for {business} takes more time than it "
       "should {brand} does it for you in one place. See it at {elheen_link}",
    # day 30: an easy yes or no
    4: "Hi {greeting_name} we know things get busy so we'll keep this one short. Is making bookings easier to manage "
       "something {business} is looking at in the next few months? A quick yes or not yet is perfect",
    # day 60: the whole thing again
    5: "Hi {greeting_name} checking in from {brand}. Every booking and enquiry for {business} in one place and none "
       "missed. Happy to walk you through it. See it at {elheen_link}",
    # day 90: the last one
    6: "Hi {greeting_name} we haven't heard back so this is our last email for now. If managing bookings for {business} "
       "ever becomes a headache just reply here and we'll pick it up from there. Wishing you all the best",
}
BOOKING_DRAFT_INTERESTED = (
    "Thanks[[ {first_name}]]. Here's how it works in short. [What {brand} does for them: where their bookings and "
    "enquiries show up and what they can do with them]\n\n[Price and how to get started]\n\n"
    "You can see it at {elheen_link}\n\nEasiest to chat on WhatsApp. Our number is {whatsapp}"
)
BOOKING_QUESTION_ANSWERS = [
    (r"how much|price|cost|charge|fee|rate|\baed\b|pay|expensive|cheap|trial|free",
     "[What it costs, and whether there's a free trial]"),
    (r"whatsapp|instagram|call|phone|integrat|connect|calendar|google",
     "[How it connects to WhatsApp, Instagram, calls and their calendar]"),
    (r"how long|setup|set up|start|onboard|learn|easy|difficult|staff|team",
     "[How setup works and how long it takes]"),
    (r"who are you|company|based|where|legit|clients|examples|demo|walkthrough|video",
     "[A line about you and {brand}, or a time for a quick walkthrough]"),
]
BOOKING_DRAFT_QUESTION_CLOSE = "Happy to show you a quick walkthrough for {business}. Easiest to chat on WhatsApp. Our number is {whatsapp}"

CAMPAIGN_OF_SEGMENT = {"A": "website", "B": "website", "C": "website", "N": "ads", "G": "ads", "R": "ads", "K": "booking"}

# Follow ups: same thread, each one short and from a different angle, so a lead hears from us regularly
# without reading the same email twice. Days are in schedule.FOLLOW_UP_DAYS (3, 7, 14, 30, 60, 90).
# No links in any cold email: people don't click links from someone they don't know. When they ask to see
# your work, the reply drafted for them has your portfolio pictures inside the email (see portfolio.py).
# Each follow up a different angle (Hormozi), never "just following up" twice, and nothing free.
WEB_LINKS = "Book a call here {meeting_link} or fill in this form and we'll call you {form_link}"
FOLLOW_UP = {
    # day 3: the risk taken away
    1: "Hi {greeting_name} bringing this back up in case it got buried. Nothing upfront and you only pay once you're "
       "happy with the website. " + WEB_LINKS + ".",
    # day 7: proof, one yes away
    2: "Hi {greeting_name} one more thought. Happy to send over a few websites we've built so you can see the style. "
       "Just reply yes",
    # day 14: the pain
    3: "Hi {greeting_name} just checking in. Most customers look a business up before they get in touch and if "
       "{business} isn't there they call someone else. " + WEB_LINKS + ".",
    # day 30: an easy yes or no
    4: "Hi {greeting_name} we know things get busy so we'll keep this one short. Is a website for {business} on your "
       "list for the next few months? A quick yes or not yet is perfect",
    # day 60: the whole offer again, with what comes after
    5: "Hi {greeting_name} checking in from RizcoReach. Our offer for {business} is still open. Nothing upfront and you "
       "only pay once you're happy with the website. We also handle SEO, Google Maps and any changes you need. "
       + WEB_LINKS + ".",
    # day 90: a friendly close, the door left open
    6: "Hi {greeting_name} we haven't heard back so this is our last email for now. If a website for {business} ever "
       "comes up just reply here and we'll pick it up from there. Wishing you all the best with the business",
}

SIGNATURE = """{sender_name}
{company}
WhatsApp {whatsapp}"""

OPT_OUT = "Not relevant? Just reply no and we won't email again"

# Reply drafts. These are never sent for you: they go in the report and your Drafts folder.
# PICTURES marks where your portfolio pictures go in the Gmail draft. Without pictures the portfolio link is used.
PICTURES = "<<your portfolio pictures>>"
DRAFT_INTERESTED_PICTURES = (
    "Thanks[[ {first_name}]]. Here are a few websites we've built so you can see the style\n\n" + PICTURES + "\n\n"
    "If you like the style we can put together a quick preview for {business} so you can see it before deciding "
    "anything. Easiest to chat on WhatsApp. Our number is {whatsapp}"
)
EXAMPLES_PICTURES = "Here are a few websites we've built so you can see the style\n\n" + PICTURES
DRAFT_INTERESTED = (
    "Thanks[[ {first_name}]]. Here are some sites we've built: {examples_link}\n\n"
    "If you like the style we can put together a quick preview for {business} so you can see it before deciding "
    "anything. Easiest to chat on WhatsApp. Our number is {whatsapp}"
)

# For someone who said "not now": back on your Reply to these list after 60 days with this drafted. You send it.
CHECK_IN = {
    "website": "Hi[[ {first_name}]]. A while back you mentioned it wasn't the right time for a website for {business}. "
               "Just checking in to see if now is any better. Happy to put together a free preview whenever you're ready",
    "ads": "Hi[[ {first_name}]]. A while back you mentioned it wasn't the right time for Facebook and Instagram ads for "
           "{business}. Just checking in to see if now is any better. Happy to walk you through how it works whenever you're ready",
    "booking": "Hi[[ {first_name}]]. A while back you mentioned it wasn't the right time to look at bookings for "
               "{business}. Just checking in to see if now is any better. Happy to show you how {brand} works whenever you're ready",
}

# Short answers for common questions. Anything in [brackets] is for you to fill in before sending.
QUESTION_ANSWERS = [
    (r"how much|price|cost|charge|fee|budget|\baed\b|rate|quote|expensive|cheap|pay",
     "It's {price} AED for the website with nothing upfront. You only pay once you've seen it and you're happy with it"),
    (r"maintain|maintenance|update|upkeep|seo|after it|after launch|support|changes|edit|monthly",
     "Once it's live the SEO and management plan is {care_price} AED a month. That covers your SEO, Google Maps updates, edits, fixes and any changes you need. Totally up to you"),
    (r"how long|when can|timeline|time frame|timeframe|deadline|days|weeks|ready by|quick",
     "[How long it takes, for example: a first version within X days]"),
    (r"hosting|domain|server|email address|\.com|\.ae",
     "[Domain and hosting: what's included and what they pay for]"),
    (r"include|pages|what do (i|we) get|features|booking|whatsapp button|arabic|language|shop|e ?commerce|payment",
     "[What's included: pages, booking or WhatsApp button, Arabic if they want it]"),
    (r"example|portfolio|previous|samples|work you|sites you|websites you",
     "Here are some sites we've built: {examples_link}"),
    (r"who are you|where are you|company|based|office|meet|location|trade licen[cs]e|legit",
     "[A line about you and RizcoReach]"),
]
DRAFT_QUESTION_OPEN = "Thanks[[ {first_name}]]. Good question."
DRAFT_QUESTION_FALLBACK = "[Answer their question here]"
DRAFT_QUESTION_CLOSE = (
    "If it helps we can put together a quick preview for {business} so you can see it before deciding anything. "
    "Easiest to chat on WhatsApp. Our number is {whatsapp}"
)

# Ideas for the next version once a test has 100 sends per version (shown in the report).
NEXT_VARIANT_IDEAS = {
    "K": [
        "Name their niche: 'most salons we talk to take bookings on WhatsApp'",
        "Ask 'Do bookings ever get missed when it's busy?' as the whole question",
        "Shorter: the question about bookings and one line about {brand}",
    ],
    "R": [
        "Ask how many of their ad enquiries last month turned into bookings, as the whole question",
        "Name the ad they're running and what kind of enquiries it probably brings",
        "Shorter: the observation, the screening line and the question",
    ],
    "N": [
        "Name their niche: 'most salons near you are running ads right now' (only if you checked)",
        "Offer to show them 3 ads a competitor is running, as the question",
        "Shorter: the observation, the screening line and the question",
    ],
    "G": [
        "Open with a question about where their customers come from today",
        "Lead with the lead screening: 'you only talk to genuine people'",
        "Ask 'Are you open to a quick explanation of how it works?' instead",
    ],
    "A": [
        "Swap the question for the free homepage preview: 'Want me to mock up a homepage for {business}?'",
        "Cut the middle paragraph so the email is three short lines",
        "Ask 'Is anyone already building your website?' at the end",
    ],
    "B": [
        "Lead with the free preview: 'We could mock up a homepage for {business} so you can see it first'",
        "Ask 'Is a website on your list this year?' at the end",
        "Name their niche in the first line, for example 'We were looking up salons in Al Barsha'",
    ],
    "C": [
        "Shorter: just the observation and the question, price in the second line",
        "Offer a free homepage preview instead of examples",
        "Put the observation in the subject, like '{business} on phones' (only for the mobile observation)",
    ],
}


# ----------------------------------------------------------------------------- rendering

_OPTIONAL = re.compile(r"\[\[(.*?)\]\]", re.S)
_VAR = re.compile(r"\{(\w+)\}")


def render(template: str, values: Dict[str, str]) -> str:
    def optional(m: "re.Match[str]") -> str:
        inner = m.group(1)
        return inner if all(values.get(n) for n in _VAR.findall(inner)) else ""

    text = _OPTIONAL.sub(optional, template)
    return _VAR.sub(lambda m: str(values.get(m.group(1), "{%s}" % m.group(1))), text)


# Leads imported before the emails said "we" have the old "I" wording saved with them. Brought up to date when sent.
_OLD_OBSERVATION = [
    (re.compile(r"\bwhen I (tried|opened)\b"), r"when we \1"),
    (re.compile(r"^I couldn't see an easy way"), "We couldn't see an easy way"),
    (re.compile(r"^I think a fresh modern version"), "We think a fresh modern version"),
]


def _we(observation: str) -> str:
    for rx, new in _OLD_OBSERVATION:
        observation = rx.sub(new, observation)
    return observation


def ads_values(settings: Settings) -> Dict[str, str]:
    """The Meta ads offer in words: the price, and the guarantee."""
    monthly, setup, days = settings.ads_monthly_price, settings.ads_setup_price, settings.ads_guarantee_days
    fee = "No setup fee and" if not setup else "A {:,} AED setup fee and".format(setup)
    guarantee = ("No qualified lead in %d days? Full refund" % days) if days else "Stop any time"
    clause = ("if there's no qualified lead in %d days you get a full refund" % days) if days else "you can stop any time"
    return {
        "ads_offer": "{} one flat monthly rate of {:,} AED".format(fee, monthly),
        "ads_offer_plain": "{} one flat monthly rate".format(fee),
        "ads_offer_short": ("No setup fee, just {:,} AED a month".format(monthly) if not setup else
                            "{:,} AED to set up, then {:,} AED a month".format(setup, monthly)),
        "ads_offer_sentence": "{} one flat monthly rate of {:,} AED.".format(fee, monthly),
        "ads_guarantee": guarantee,
        "ads_guarantee_lower": clause,
        "ads_price_line": ("There's no setup fee, just {:,} AED a month".format(monthly) if not setup else
                           "It's {:,} AED to set up and then {:,} AED a month".format(setup, monthly))
                          + (" and if you don't get a qualified lead in the first %d days we refund our fee in full." % days if days else "."),
    }


def lead_vars(lead, settings: Settings) -> Dict[str, str]:
    get = (lambda k: (lead[k] if k in lead.keys() else "") or "") if hasattr(lead, "keys") else (lambda k: lead.get(k) or "")
    business = get("business") or names.clean_business(get("business_name"))
    area = names.clean_area(get("area"), get("address"))
    in_city, city = names.city_words(area, get("address"))
    first = get("first_name")
    return {
        "first_name": first,
        "greeting_name": first or "there",
        "business": business,
        "subject_business": names.subject_name(business),
        "area": area,
        "in_city": in_city,
        "city": city,
        "found_on": names.found_on(get("source"), get("instagram")),
        "observation": _we(get("observation")),
        "sender_name": settings.from_name,
        "whatsapp": names.format_whatsapp(settings.whatsapp),
        "examples_link": settings.examples_link,
        "meeting_link": settings.meeting_link,
        "form_link": settings.form_link,
        "elheen_link": settings.elheen_link,
        "price": "{:,}".format(settings.website_price),
        "care_price": "{:,}".format(settings.care_price),
        "ads_setup": "{:,}".format(settings.ads_setup_price),
        "ads_monthly": "{:,}".format(settings.ads_monthly_price),
        **ads_values(settings),
        "brand": settings.booking_brand,
        # The name under the sender's: the booking system's for its emails, RizcoReach for the rest.
        "company": settings.booking_brand if campaign_of_values(lead) == "booking" else settings.company,
    }


def signature(values: Dict[str, str]) -> str:
    return render(SIGNATURE, values)


def campaign_of_values(lead) -> str:
    """campaign_of for a lead row or a plain dict (lead_vars takes both)."""
    try:
        return campaign_of(lead)
    except (KeyError, IndexError, TypeError):
        return "website"


def campaign_of(lead) -> str:
    keys = lead.keys() if hasattr(lead, "keys") else []
    return ("campaign" in keys and lead["campaign"]) or CAMPAIGN_OF_SEGMENT.get(lead["segment"], "website")


def first_email(lead, variant: str, settings: Settings) -> Tuple[str, str, str]:
    """(subject, body, full text). body is the part counted for the 80 word limit."""
    values = lead_vars(lead, settings)
    segment = lead["segment"]
    template = FIRST_EMAIL[(segment, variant)]
    limit = word_limit(lead)
    full_plan, short_plan, shortest_plan = PLAN_LINE
    # Under 80 words: keep their area if we can (it shows we looked), then the longest plan line that fits. A very
    # long business name is shortened the way the subject line does it ("Al Noor Premium") as the last resort.
    name, short_name = values["business"], values["subject_business"]
    for business, area, plan in ((name, values["area"], full_plan), (name, values["area"], short_plan),
                                 (name, "", full_plan), (name, "", short_plan), (name, values["area"], shortest_plan),
                                 (name, "", shortest_plan), (short_name, "", shortest_plan)):
        body = render(template, dict(values, business=business, area=area, plan=render(plan, values)))
        prose = body
        for u in allowed_links(settings):  # your own links don't count as words
            prose = prose.replace(u, " ")
        if word_count(prose) < limit:
            break
    subject = render(ADS_SUBJECT if segment in ADS_OPEN else BOOKING_SUBJECT if segment == "K" else SUBJECT, values)
    ps = ("\n\n" + render(ADS_PS[variant], values)) if segment in ADS_OPEN else ""
    full = "%s\n\n%s%s\n\n%s" % (body, signature(values), ps, OPT_OUT)
    return subject, body, full


def word_limit(lead) -> int:
    """How many words a first email may have (the Meta ads one is longer: your script, with the PS not counted)."""
    return MAX_WORDS.get(campaign_of_values(lead), 80)


def follow_up(lead, step: int, settings: Settings) -> Tuple[str, str]:
    """(body, full text) for follow up 1 or 2, before the quoted original."""
    values = lead_vars(lead, settings)
    campaign = campaign_of(lead)
    body = render((ADS_FOLLOW_UP if campaign == "ads" else BOOKING_FOLLOW_UP if campaign == "booking" else FOLLOW_UP)[step], values)
    return body, "%s\n\n%s\n\n%s" % (body, signature(values), OPT_OUT)


def quote(original_text: str, sent_at: datetime, from_name: str, from_email: str) -> str:
    """The quoted first email under a follow up, the way a mail app writes it."""
    when = "%s, %d %s %d at %s" % (sent_at.strftime("%a"), sent_at.day, sent_at.strftime("%b"), sent_at.year, sent_at.strftime("%H:%M"))
    quoted = "\n".join(("> " + line) if line else ">" for line in original_text.splitlines())
    return "On %s, %s <%s> wrote:\n\n%s" % (when, from_name, from_email, quoted)


def reply_subject(subject: str) -> str:
    return subject if re.match(r"^\s*re\s*:", subject or "", re.I) else "Re: " + (subject or "")


def check_in(lead, settings: Settings) -> str:
    """The check in for someone who said not now, signed with your name."""
    campaign = campaign_of(lead)
    return render(CHECK_IN[campaign if campaign in CHECK_IN else "website"], lead_vars(lead, settings)) + "\n\n" + settings.from_name


def draft_reply(classification: str, lead, their_text: str, settings: Settings, pictures: bool = False) -> Optional[str]:
    """A reply for you to check and send yourself. Only for interested replies and questions.

    pictures: your portfolio pictures go in the email (the PICTURES mark shows where) instead of the link."""
    values = lead_vars(lead, settings)
    sign = values["sender_name"]
    ads = campaign_of(lead) == "ads"
    booking = campaign_of(lead) == "booking"
    if classification == "interested" and "?" not in (their_text or ""):
        if booking:
            return render(BOOKING_DRAFT_INTERESTED, values) + "\n\n" + sign
        if ads:
            return render(ADS_DRAFT_INTERESTED, values) + "\n\n" + sign
        return render(DRAFT_INTERESTED_PICTURES if pictures else DRAFT_INTERESTED, values) + "\n\n" + sign
    if classification in ("interested", "question"):
        text = (their_text or "").lower()
        answers: List[str] = []
        for pattern, answer in (BOOKING_QUESTION_ANSWERS if booking else ADS_QUESTION_ANSWERS if ads else QUESTION_ANSWERS):
            if re.search(pattern, text) and answer not in answers:
                answers.append(EXAMPLES_PICTURES if pictures and "{examples_link}" in answer else answer)
        if not answers:
            answers = [DRAFT_QUESTION_FALLBACK]
        close = BOOKING_DRAFT_QUESTION_CLOSE if booking else DRAFT_QUESTION_CLOSE
        parts = [render(DRAFT_QUESTION_OPEN, values)] + [render(a, values) for a in answers[:3]] + [render(close, values)]
        return "\n\n".join(parts) + "\n\n" + sign
    return None


# ----------------------------------------------------------------------------- checks

_URL = re.compile(r"https?://\S+|www\.\S+|\b[\w]+\.(com|ae|net|org|io|co|me|info|biz)\b", re.I)
_DASH = re.compile("[%s]" % re.escape(names.DASHES))


def word_count(text: str) -> int:
    return len(re.findall(r"[A-Za-z0-9؀-ۿ']+", text or ""))


def allowed_links(settings) -> Tuple[str, ...]:
    """The only links a cold email may carry: your booking page and your form (the Meta ads emails use them)."""
    return tuple(u for u in (getattr(settings, "meeting_link", ""), getattr(settings, "form_link", ""),
                             getattr(settings, "elheen_link", "")) if u)


def lint(subject: str, body: str, full: str, step: int, allowed: Tuple[str, ...] = (config.DEFAULT_MEETING_LINK, config.DEFAULT_FORM_LINK, config.DEFAULT_ELHEEN_LINK),
         limit: int = 80) -> Tuple[List[str], List[str]]:
    """(problems, warnings). Any problem stops that email from being sent. Your own booking and form links are fine."""
    problems: List[str] = []
    warnings: List[str] = []
    for u in sorted(allowed, key=len, reverse=True):
        body, full = body.replace(u, " "), full.replace(u, " ")
    everything = body + "\n" + full
    without_urls = _URL.sub(" ", everything) if step else everything
    if _DASH.search(without_urls) or _DASH.search(subject):
        problems.append("contains a dash")
    if ";" in everything or ";" in subject:
        problems.append("contains a semicolon")
    if "{" in full or "}" in full or "[[" in full or "{" in subject:
        problems.append("a template field was not filled in")
    if not full.rstrip().endswith(OPT_OUT):
        problems.append("does not end with the opt out line")
    if step == 0:
        n = word_count(body)
        if n >= limit:
            problems.append("too long: %d words (keep it under %d)" % (n, limit))
        if _URL.search(full):
            problems.append("has a link (no links in the first email)")
        sw = len(subject.split())
        if not 2 <= sw <= 4:
            problems.append("subject has %d words (use 2 to 4)" % sw)
        if re.match(r"^\s*(re|fwd?)\s*:", subject, re.I):
            problems.append('first email subject starts with "Re:"')
        if body.count(",") > 2:
            warnings.append("%d commas (fewer reads more natural)" % body.count(","))
        last_line = body.strip().splitlines()[-1]
        if not last_line.rstrip().endswith("?"):
            warnings.append("does not end with a question")
    return problems, warnings
