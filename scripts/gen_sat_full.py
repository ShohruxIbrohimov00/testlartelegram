#!/usr/bin/env python3
"""SAT formatidagi to'liq mashq testi: backend/catalog/sat-full-1.json ni yaratadi.

Tuzilma (Digital SAT kabi): Reading and Writing — 1-modul 27, 2-modul oson 27 / qiyin 27 (32 daqiqadan);
Math — 1-modul 22, 2-modul oson 22 / qiyin 22 (35 daqiqadan). O'quvchi 98 savol ishlaydi, 134 daqiqa.
Savollar original (TestAI). Matematika savollari generator bilan, javoblari kod bilan hisoblanadi.

    python3 scripts/gen_sat_full.py
"""
import json
import math
import os
import random
from fractions import Fraction

R = random.Random(2026)


def single(text, correct, wrong):
    """To'g'ri javob + 3 ta noto'g'ri; variantlar tartibi aralashtiriladi."""
    opts = [str(correct)] + [str(w) for w in wrong]
    assert len(set(opts)) == 4, opts
    order = list(range(4))
    R.shuffle(order)
    return {"type": "single", "text": text, "options": [opts[i] for i in order], "correct": order.index(0)}


def grid(text, *accept):
    return {"type": "text", "text": text, "accept": [str(a) for a in accept], "hint": "Javobni son bilan yozing (masalan: 12, -3, 0.5 yoki 1/2)", "correct": -1}


def num(x):
    if isinstance(x, Fraction):
        return str(x.numerator) if x.denominator == 1 else f"{x.numerator}/{x.denominator}"
    if isinstance(x, float) and x.is_integer():
        return str(int(x))
    return str(x)


def frac_accept(f):
    f = Fraction(f)
    out = [num(f)]
    d = float(f)
    if abs(d * 10000 - round(d * 10000)) < 1e-9:
        out.append(f"{d:g}")
    else:  # SAT: o'nli javob — kesilgan yoki yaxlitlangan 4 xona
        out += [f"{math.floor(d * 10000) / 10000:.4f}", f"{round(d, 4):.4f}"]
    return out


# ===================== Reading and Writing =====================
# (matn, to'g'ri, [noto'g'rilar])
Q = "Which choice completes the text with the most logical and precise word or phrase?"
SE = "Which choice completes the text so that it conforms to the conventions of Standard English?"
TR = "Which choice completes the text with the most logical transition?"
MI = "Which choice best states the main idea of the text?"

RW_M1 = [
    (f"Marine biologist Ayana Johnson's research is ______: it combines ecology, economics, and policy to propose practical solutions to overfishing.\n\n{Q}", "interdisciplinary", ["redundant", "superficial", "inconclusive"]),
    (f"Because the old bridge had become structurally ______, city engineers closed it until repairs could be completed.\n\n{Q}", "unsound", ["ornate", "prominent", "stable"]),
    (f"The poet's later work is notably ______: she replaced the elaborate imagery of her early collections with plain, direct language.\n\n{Q}", "spare", ["ornamental", "verbose", "archaic"]),
    (f"Researchers found the results ______, since the same pattern appeared in three independent experiments.\n\n{Q}", "compelling", ["anecdotal", "dubious", "trivial"]),
    (f"Although the company's first product sold poorly, the founders were ______ and quickly released an improved version.\n\n{Q}", "resilient", ["complacent", "indifferent", "hesitant"]),
    (f"The historian argues that the treaty did not end the conflict so much as ______ it, delaying hostilities for only a decade.\n\n{Q}", "postpone", ["resolve", "celebrate", "document"]),
    (f"Mangrove roots ______ coastlines by trapping sediment and reducing the force of incoming waves.\n\n{Q}", "stabilize", ["erode", "flood", "decorate"]),
    (f"Researchers studying urban birds noticed that great tits in noisy cities sing at higher pitches than those in quiet forests. Because low-frequency traffic noise masks low notes, higher songs are more likely to be heard by other birds.\n\n{MI}", "City birds may adjust their songs so that they can be heard over traffic noise.", ["Great tits prefer forests to cities.", "Traffic noise has no effect on bird behavior.", "Birds in forests sing more often than birds in cities."]),
    ("In 1928, Alexander Fleming noticed that mold contaminating one of his bacterial cultures had killed the surrounding bacteria. Rather than discarding the plate, he investigated the mold, eventually identifying the substance later known as penicillin.\n\nBased on the text, what can most reasonably be inferred about Fleming?", "He recognized the significance of an unexpected observation.", ["He intentionally added mold to his cultures.", "He was trying to grow mold as food.", "He discarded most of his experiments."]),
    ("A survey of 200 students found that 64% read for pleasure at least once a week, while 22% read for pleasure less than once a month.\n\nWhich choice most accurately describes the data?", "Most of the surveyed students read for pleasure at least weekly.", ["Fewer than half of the students read for pleasure weekly.", "22% of the students read every day.", "All of the students read at least once a month."]),
    ("A researcher claims that bilingual children are better at switching between tasks than monolingual children are.\n\nWhich finding, if true, would most directly support the researcher's claim?", "In a sorting game, bilingual children adapted to a rule change faster than monolingual children of the same age.", ["Bilingual children had larger vocabularies in their first language.", "Monolingual children said they enjoyed the sorting game more.", "Both groups of children were the same age."]),
    ("Scientists once believed that the human brain stops forming new neurons after childhood. In the 1990s, however, studies found new neurons developing in the adult hippocampus, a region linked to memory.\n\nWhich choice best describes the overall structure of the text?", "It presents an earlier belief and then describes findings that challenged it.", ["It describes a biological process step by step.", "It compares two regions of the brain.", "It argues that memory cannot be improved."]),
    ("The Great Wall of China is often said to be visible from space with the naked eye. Astronauts, however, report that the wall is extremely difficult to see from low Earth orbit because it is narrow and similar in color to the land around it.\n\nWhich choice best describes the main purpose of the text?", "To correct a common misconception", ["To describe how the wall was built", "To praise the work of astronauts", "To explain why the wall is narrow"]),
    (f"The collection of rare manuscripts ______ kept in a climate-controlled room.\n\n{SE}", "is", ["are", "were", "have been"]),
    (f"Maria Montessori opened her first school in Rome in ______ her teaching methods soon spread around the world.\n\n{SE}", "1907;", ["1907,", "1907", "1907 that"]),
    (f"Each of the volunteers ______ given a badge on the first day of the festival.\n\n{SE}", "was", ["were", "are", "have been"]),
    (f"The engineers tested three ______ aluminum, and carbon fiber.\n\n{SE}", "materials: steel,", ["materials; steel,", "materials, steel", "materials steel,"]),
    (f"When the orchestra finished ______ final piece, the audience rose and applauded.\n\n{SE}", "its", ["their", "it's", "they're"]),
    (f"By the time the rescue team arrived, the hikers ______ for two days.\n\n{SE}", "had waited", ["wait", "will wait", "are waiting"]),
    (f"Walking through the ancient city of Bukhara, ______\n\n{SE}", "the travelers admired the carved wooden doors.", ["the carved wooden doors impressed the travelers.", "the doors, carved from wood, were admired.", "admiration for the carved doors grew."]),
    (f"Solar panels have become far cheaper over the last decade. ______, more households can now afford to install them.\n\n{TR}", "As a result", ["Nevertheless", "In contrast", "For instance"]),
    (f"Honeybees are essential pollinators for many crops. ______, their populations have declined sharply in some regions.\n\n{TR}", "However", ["Therefore", "Similarly", "In other words"]),
    (f"Octopuses can change color in milliseconds. ______, they can alter the texture of their skin to resemble rocks or coral.\n\n{TR}", "Moreover", ["Instead", "Consequently", "Nonetheless"]),
    (f"Early maps of North America were often inaccurate. ______, several seventeenth-century maps showed California as an island.\n\n{TR}", "For example", ["However", "Thus", "Meanwhile"]),
    ("While researching a topic, a student has taken the following notes:\n• The Aral Sea was once the fourth-largest lake in the world.\n• In the 1960s, the rivers feeding it were diverted for irrigation.\n• By 2010, it had shrunk to about 10% of its original size.\n\nThe student wants to explain the cause of the Aral Sea's decline. Which choice most effectively uses relevant information from the notes to accomplish this goal?", "Because the rivers feeding it were diverted for irrigation in the 1960s, the Aral Sea shrank dramatically.", ["The Aral Sea was once the fourth-largest lake in the world.", "By 2010, the Aral Sea was about 10% of its original size.", "The Aral Sea is a lake that once had rivers flowing into it."]),
    ("While researching a topic, a student has taken the following notes:\n• Ulugh Beg was a fifteenth-century ruler of Samarkand.\n• He built a large observatory in the 1420s.\n• His star catalogue listed the positions of more than 1,000 stars.\n\nThe student wants to emphasize Ulugh Beg's scientific achievement. Which choice most effectively uses relevant information from the notes to accomplish this goal?", "Ulugh Beg's star catalogue recorded the positions of more than 1,000 stars.", ["Ulugh Beg ruled Samarkand in the fifteenth century.", "Samarkand was ruled by Ulugh Beg.", "Ulugh Beg lived during the fifteenth century."]),
    (f"The first draft of the essay was far longer than the word limit allowed. ______, the author cut nearly half of it.\n\n{TR}", "Accordingly", ["Nevertheless", "Likewise", "On the other hand"]),
]

RW_EASY = [
    (f"The instructions were so ______ that everyone understood them right away.\n\n{Q}", "clear", ["confusing", "lengthy", "hidden"]),
    (f"After running the marathon, Dilnoza felt ______ and went straight to sleep.\n\n{Q}", "exhausted", ["energetic", "curious", "cheerful"]),
    (f"The library is a ______ place, so visitors speak softly.\n\n{Q}", "quiet", ["noisy", "crowded", "busy"]),
    (f"The scientist kept a careful ______ of the plant's growth each day.\n\n{Q}", "record", ["guess", "mistake", "joke"]),
    (f"Farmers must ______ their crops regularly during dry weather.\n\n{Q}", "water", ["ignore", "sell", "paint"]),
    (f"Because the road was ______, drivers moved slowly and carefully.\n\n{Q}", "icy", ["empty", "wide", "new"]),
    (f"The teacher ______ the class for its hard work on the project.\n\n{Q}", "praised", ["blamed", "forgot", "ignored"]),
    (f"Camels can travel long distances without drinking water. They store fat in their humps, which provides energy when food is scarce.\n\n{MI}", "Camels have features that help them survive in harsh conditions.", ["Camels need to drink water every hour.", "Camel humps are filled with water.", "Camels cannot travel far."]),
    ("Aziz planted tomato seeds in April. By July, his garden was full of ripe tomatoes, which he shared with his neighbors.\n\nAccording to the text, what did Aziz do with the tomatoes?", "He shared them with his neighbors.", ["He sold them at a market.", "He planted them in July.", "He gave them to his school."]),
    ("A class recorded the temperature each morning for one week: Monday 12°C, Tuesday 14°C, Wednesday 15°C, Thursday 17°C, Friday 18°C.\n\nWhich choice best describes the data?", "The morning temperature rose each day.", ["The morning temperature fell each day.", "Monday was the warmest day.", "The temperature stayed the same all week."]),
    ("Many people think goldfish have a memory of only three seconds. In experiments, however, goldfish learned to press a lever for food and remembered how to do it for months.\n\nWhich choice best describes the main purpose of the text?", "To show that a popular belief about goldfish is wrong", ["To explain how to feed goldfish", "To describe the colors of goldfish", "To argue that goldfish should live in rivers"]),
    ("Recycling one aluminum can saves enough energy to run a television for about three hours.\n\nWhich choice best states what the text suggests?", "Recycling aluminum can save a significant amount of energy.", ["Televisions are made of aluminum.", "Aluminum cannot be recycled.", "Watching television saves energy."]),
    ("The Registan in Samarkand is a public square surrounded by three madrasas. Built between the fifteenth and seventeenth centuries, the madrasas are decorated with colorful tiles.\n\nAccording to the text, how many madrasas surround the Registan?", "Three", ["Two", "Four", "Fifteen"]),
    (f"Every morning, my sister ______ to school with her friends.\n\n{SE}", "walks", ["walk", "walking", "have walked"]),
    (f"The neighbors' dogs ______ barking loudly last night.\n\n{SE}", "were", ["was", "is", "be"]),
    (f"Tashkent is the ______ city in Uzbekistan.\n\n{SE}", "largest", ["most large", "larger", "more larger"]),
    (f"The students handed in ______ homework on time.\n\n{SE}", "their", ["there", "they're", "its"]),
    (f"Yesterday evening, we ______ a documentary about volcanoes.\n\n{SE}", "watched", ["watch", "watching", "will watch"]),
    (f"Have you finished reading the book ______\n\n{SE}", "yet?", ["yet.", "yet,", "yet;"]),
    (f"The museum has paintings, ______ and ancient coins.\n\n{SE}", "sculptures,", ["sculptures;", "sculptures:", "sculptures."]),
    (f"It started to rain heavily. ______, we opened our umbrellas.\n\n{TR}", "So", ["However", "Although", "Instead"]),
    (f"Cats often sleep for most of the day. ______, many dogs need long walks and lots of exercise.\n\n{TR}", "In contrast", ["Therefore", "Similarly", "As a result"]),
    (f"Apples are good for your health. ______, they contain fiber and several vitamins.\n\n{TR}", "For example", ["However", "Instead", "Otherwise"]),
    (f"First, mix the flour and the sugar. ______, add the eggs and stir well.\n\n{TR}", "Next", ["However", "In contrast", "For example"]),
    (f"The museum was closed on Monday. ______, we visited it on Tuesday.\n\n{TR}", "Therefore", ["However", "For example", "Similarly"]),
    ("While researching a topic, a student has taken the following notes:\n• The Amu Darya is a river in Central Asia.\n• It is about 2,400 km long.\n\nThe student wants to state the length of the river. Which choice most effectively uses relevant information from the notes to accomplish this goal?", "The Amu Darya is about 2,400 km long.", ["The Amu Darya is a river in Central Asia.", "Rivers are important in Central Asia.", "Central Asia has many rivers."]),
    (f"Lola practiced the piano every day for a year. ______, she won first prize at the national competition.\n\n{TR}", "Eventually", ["Instead", "Otherwise", "In contrast"]),
]

RW_HARD = [
    (f"The diplomat's statement was deliberately ______, allowing both sides to interpret it as support for their own positions.\n\n{Q}", "ambiguous", ["unequivocal", "incendiary", "verbose"]),
    (f"Far from being ______, the scientist's conclusions were the product of years of painstaking measurement.\n\n{Q}", "conjectural", ["rigorous", "empirical", "meticulous"]),
    (f"The architect's design is ______ of traditional Central Asian forms: its domes and arches recall Timurid buildings without copying them.\n\n{Q}", "evocative", ["dismissive", "ignorant", "derivative"]),
    (f"Critics found the film's plot ______, its many twists so improbable that they undermined the story's emotional impact.\n\n{Q}", "contrived", ["understated", "plausible", "linear"]),
    (f"Rather than ______ the earlier theory entirely, the researchers refined it to account for the new observations.\n\n{Q}", "discard", ["corroborate", "embellish", "reiterate"]),
    (f"The economist's forecast proved ______: within a year, inflation had risen almost exactly as she had predicted.\n\n{Q}", "prescient", ["erroneous", "tentative", "perfunctory"]),
    (f"Although the bacterium is ______ in soils worldwide, it was not identified until advanced genetic sequencing became available.\n\n{Q}", "ubiquitous", ["extinct", "conspicuous", "scarce"]),
    ("Ecologists long assumed that species richness declines steadily from the equator toward the poles. A 2020 survey of marine plankton, however, found that richness peaked not at the equator but in mid-latitude waters, where seasonal mixing brings nutrients to the surface. The authors suggest that nutrient availability, rather than temperature alone, may govern plankton diversity.\n\nWhich choice best describes the function of the final sentence in the text?", "It offers a possible explanation for the unexpected pattern the survey revealed.", ["It restates the assumption that ecologists long held.", "It questions the accuracy of the survey's methods.", "It describes how the survey was conducted."]),
    ("Historians of the eighteenth century note that writers often invoked \"common sense\" not as a neutral standard but as a political tool, claiming that the judgment of ordinary people could challenge the authority of elites.\n\nBased on the text, these historians would most likely agree with which statement?", "Appeals to common sense could be used to question established authority.", ["Common sense was rarely discussed in the eighteenth century.", "Elites invented the idea of common sense to protect their power.", "Eighteenth-century writers treated common sense as politically neutral."]),
    ("A team of researchers hypothesized that crows can plan for future needs.\n\nWhich finding, if true, would most strongly support the researchers' hypothesis?", "Crows chose a tool they would need to obtain food the next day, ignoring a more attractive object offered at the same time.", ["Crows used tools more often in winter than in summer.", "Crows recognized individual human faces.", "Crows preferred food that was easy to reach."]),
    ("In a memory study, participants who slept 8 hours recalled 78% of a word list, participants who slept 6 hours recalled 61%, and participants who slept 4 hours recalled 49%. The researchers concluded that ______\n\nWhich choice most effectively uses data from the study to complete the statement?", "recall declined as the amount of sleep decreased.", ["sleeping 6 hours produced the best recall.", "sleep had no measurable effect on recall.", "participants who slept 4 hours recalled more than half of the list."]),
    ("The novelist never states directly that the protagonist regrets leaving home. Instead, she describes how he lingers over old letters and still carries the key to a house he no longer owns.\n\nWhich choice best describes the novelist's approach as presented in the text?", "She conveys the character's feelings indirectly through his actions.", ["She explains the character's regret in direct statements.", "She criticizes the character for leaving home.", "She focuses mainly on the history of the house."]),
    ("Text 1: Some economists argue that remote work reduces productivity because spontaneous collaboration between colleagues declines.\nText 2: A 2023 study of software teams found that remote workers completed slightly more tasks than office workers, although they reported fewer informal conversations with colleagues.\n\nBased on the texts, how would the authors of the study in Text 2 most likely respond to the economists in Text 1?", "By noting that fewer informal conversations did not lower task completion in their study", ["By agreeing that remote work clearly reduces productivity", "By arguing that collaboration is unimportant in all industries", "By claiming that remote workers have more conversations than office workers"]),
    (f"The data collected by the two research stations ______ that the glacier is retreating faster than predicted.\n\n{SE}", "suggest", ["suggests", "has suggested", "is suggesting"]),
    (f"The sculptor Barbara Hepworth, whose abstract forms ______ British modernism, often carved directly into stone and wood.\n\n{SE}", "helped define", ["helping define", "to help define", "having helped defining"]),
    (f"Ibn Sina's Canon of Medicine was used in European universities for ______ its influence on medical education was profound.\n\n{SE}", "centuries;", ["centuries,", "centuries", "centuries, and,"]),
    (f"Neither the director nor the actors ______ aware that the camera was still recording.\n\n{SE}", "were", ["was", "has been", "is"]),
    (f"The committee reviewed the proposals and selected the one ______ budget was the most realistic.\n\n{SE}", "whose", ["who's", "which", "that's"]),
    (f"In 1961, Yuri Gagarin became the first human to orbit ______ flight lasted 108 minutes.\n\n{SE}", "Earth; his", ["Earth, his", "Earth his", "Earth, which his"]),
    (f"Having analyzed thousands of satellite images, ______\n\n{SE}", "the researchers concluded that the forest had shrunk by 12 percent.", ["the forest was found to have shrunk by 12 percent.", "a 12 percent decline in the forest was concluded.", "it was concluded that the forest had shrunk."]),
    (f"The new vaccine was highly effective in clinical trials. ______, distributing it to remote regions proved difficult because it required constant refrigeration.\n\n{TR}", "Nevertheless", ["Consequently", "Specifically", "Likewise"]),
    (f"Early telescopes produced blurry images because different colors of light focused at different points. ______, Isaac Newton designed a telescope that used a curved mirror instead of a lens.\n\n{TR}", "To address this problem", ["Similarly", "In contrast to this", "For instance"]),
    (f"The city's population doubled between 1990 and 2010. ______, the number of public schools barely changed, and classrooms became overcrowded.\n\n{TR}", "However", ["Therefore", "For example", "Likewise"]),
    (f"Some deep-sea fish produce their own light. ______, the anglerfish uses a glowing lure to attract prey in the darkness.\n\n{TR}", "For instance", ["Nonetheless", "Conversely", "Thus"]),
    ("While researching a topic, a student has taken the following notes:\n• Al-Khwarizmi was a ninth-century scholar.\n• His book on calculation introduced systematic methods for solving equations.\n• The word \"algorithm\" comes from the Latin form of his name.\n• The word \"algebra\" comes from the title of his book.\n\nThe student wants to emphasize Al-Khwarizmi's lasting influence on modern vocabulary. Which choice most effectively uses relevant information from the notes to accomplish this goal?", "Both \"algorithm\" and \"algebra\" derive from Al-Khwarizmi's name and work.", ["Al-Khwarizmi was a ninth-century scholar who wrote about calculation.", "Al-Khwarizmi's book introduced methods for solving equations.", "Al-Khwarizmi lived and worked in the ninth century."]),
    ("While researching a topic, a student has taken the following notes:\n• Study A had 30 participants; meditation reduced stress scores by 20%.\n• Study B had 600 participants; meditation reduced stress scores by 8%.\n\nThe student wants to contrast the sample sizes and results of the two studies. Which choice most effectively uses relevant information from the notes to accomplish this goal?", "While Study A, with 30 participants, found a 20% reduction in stress, the much larger Study B (600 participants) found only an 8% reduction.", ["Both studies found that meditation reduced stress.", "Study B had 600 participants.", "Meditation reduced stress scores by 20% in Study A."]),
    (f"The theory was elegant and widely admired. ______, it failed to predict the results of the very experiment designed to confirm it.\n\n{TR}", "Ironically", ["Accordingly", "Similarly", "Furthermore"]),
]


# ===================== Math =====================
def m_linear(d):
    a = R.randint(2, 6 if d < 2 else 9)
    x = R.randint(-5 if d else 1, 12)
    b = R.randint(-15, 15)
    c = a * x + b
    sb = f"+ {b}" if b >= 0 else f"− {-b}"
    return single(f"If {a}x {sb} = {c}, what is the value of x?", x, [x + 1, -x if x != 0 else 2, c - b])


def m_slope(d):
    x1, y1 = R.randint(-4, 3), R.randint(-5, 5)
    m = R.choice([2, 3, -2, Fraction(1, 2), Fraction(-3, 2)][: 3 if d == 0 else 5])
    dx = 2 * R.randint(1, 3)
    x2, y2 = x1 + dx, y1 + m * dx
    return single(f"A line in the xy-plane passes through the points ({x1}, {y1}) and ({x2}, {num(y2)}). What is the slope of the line?",
                  num(m), [num(-m), num(Fraction(1) / m), num(m + 1)])


def m_eval(d):
    a, b, x = R.randint(2, 5), R.randint(-9, 9), R.randint(-3, 4)
    v = a * x * x + b
    sb = f"+ {b}" if b >= 0 else f"− {-b}"
    return grid(f"The function f is defined by f(x) = {a}x² {sb}. What is the value of f({x})?", v)


def m_percent(d):
    p, n = R.choice([10, 15, 20, 25, 30, 40]), R.choice([80, 120, 160, 200, 240, 300])
    v = p * n // 100
    return single(f"What is {p}% of {n}?", v, [v * 2, v + p, n - v])


def m_pct_change(d):
    a = R.choice([40, 50, 80, 120, 200, 250])
    p = R.choice([10, 20, 25, 30, 40, 60])
    b = a * (100 + p) // 100
    return grid(f"The price of an item increased from ${a} to ${b}. By what percent did the price increase?", p)


def m_system(d):
    x, y = R.randint(-3, 6), R.randint(-3, 6)
    a1, b1, a2, b2 = 1, 1, R.choice([2, 3]), -1
    c1, c2 = a1 * x + b1 * y, a2 * x + b2 * y
    ask = R.choice(["x", "y", "x − y"]) if d else "x"
    ans = {"x": x, "y": y, "x − y": x - y}[ask]
    return single(f"x + y = {c1}\n{a2}x − y = {c2}\n\nIf (x, y) is the solution to the system of equations above, what is the value of {ask}?",
                  ans, [ans + 1, ans - 2, ans + 3])


def m_cost(d):
    f, r = R.choice([5, 8, 10, 12, 15]), R.choice([2, 3, 4, 6])
    n = R.randint(5, 20)
    return grid(f"A taxi charges a fixed fee of ${f} plus ${r} per kilometer. A ride cost ${f + r * n}. How many kilometers long was the ride?", n)


def m_ineq(d):
    a, b = R.randint(2, 5), R.randint(1, 12)
    c = a * R.randint(2, 8) + b + R.randint(1, a - 1)
    lo = (c - b) // a + 1
    return single(f"What is the least integer value of x that satisfies {a}x + {b} > {c}?", lo, [lo - 1, lo + 1, c - b])


def m_mean(d):
    xs = [R.randint(4, 20) for _ in range(4)]
    m = R.randint(8, 16)
    fifth = 5 * m - sum(xs)
    if fifth <= 0:
        return m_mean(d)
    return grid(f"The mean of five numbers is {m}. Four of the numbers are {', '.join(map(str, xs))}. What is the fifth number?", fifth)


def m_median(d):
    xs = sorted(R.sample(range(1, 40), 7))
    sh = xs[:]
    R.shuffle(sh)
    med = xs[3]
    return single(f"What is the median of the data set {', '.join(map(str, sh))}?", med, [xs[2], xs[4], round(sum(xs) / 7)] if round(sum(xs) / 7) not in (med, xs[2], xs[4]) else [xs[2], xs[4], xs[6]])


def m_tri_area(d):
    b, h = R.choice([6, 8, 10, 12, 14]), R.choice([5, 7, 9, 11])
    return single(f"A triangle has a base of {b} centimeters and a height of {h} centimeters. What is the area of the triangle, in square centimeters?",
                  b * h // 2 if b * h % 2 == 0 else num(Fraction(b * h, 2)), [b * h, b + h, 2 * (b + h)])


def m_pyth(d):
    a, b, c = R.choice([(3, 4, 5), (5, 12, 13), (8, 15, 17), (6, 8, 10), (9, 12, 15), (7, 24, 25)])
    return single(f"A right triangle has legs of length {a} and {b}. What is the length of the hypotenuse?", c, [a + b, c + 1, abs(b - a) if abs(b - a) not in (c, a + b, c + 1) else c + 2])


def m_quad_sum(d):
    r1, r2 = R.randint(-6, 6), R.randint(-6, 6)
    if r1 == r2:
        r2 += 3
    s, p = r1 + r2, r1 * r2
    def t(v, var):
        return ("" if v == 0 else (f" + {v}{var}" if v > 0 else f" − {-v}{var}"))
    expr = "x²" + t(-s, "x") + t(p, "")
    return grid(f"What is the sum of the solutions to the equation {expr} = 0?", s)


def m_exp(d):
    m, n = R.randint(2, 7), R.randint(2, 7)
    return grid(f"If a^{m} · a^{n} = a^k for all positive values of a, what is the value of k?", m + n)


def m_ratio(d):
    a, b = R.choice([(2, 3), (3, 5), (4, 7), (1, 4)])
    k = R.randint(3, 9)
    return single(f"The ratio of boys to girls in a club is {a} to {b}. If there are {b * k} girls in the club, how many boys are there?", a * k, [b * k - a, a + b, (a + b) * k])


def m_convert(d):
    km = R.choice([2.5, 3, 4.2, 7.5])
    m = int(km * 1000)
    return single(f"How many meters are in {num(km)} kilometers? (1 kilometer = 1,000 meters)", f"{m:,}", [f"{int(km * 100):,}", f"{int(km * 10):,}", f"{m * 10:,}"])


def m_circle(d):
    r = R.randint(3, 9)
    return single(f"A circle has a radius of {r}. What is the area of the circle?", f"{r * r}π", [f"{2 * r}π", f"{r}π", f"{4 * r * r}π"])


def m_prob(d):
    a, b, c = R.randint(5, 15), R.randint(5, 15), R.randint(5, 15)
    tot = a + b + c
    f = Fraction(b, tot)
    return single(f"A bag contains {a} red, {b} blue, and {c} green marbles. If one marble is chosen at random, what is the probability that it is blue?",
                  num(f), [num(Fraction(a, tot)) if Fraction(a, tot) != f else num(Fraction(b + 1, tot)), num(Fraction(b, a + c)), num(Fraction(c + a, tot))])


def m_distribute(d):
    a, b, c = R.randint(2, 5), R.randint(1, 7), R.randint(2, 6)
    if a == c or a - c == 1 or a - c == -1:
        return m_distribute(d)
    return single(f"Which expression is equivalent to {a}(x + {b}) − {c}x?", f"{a - c}x + {a * b}",
                  [f"{a + c}x + {a * b}", f"{a - c}x + {b}", f"{a}x + {a * b - c}"])


def m_vertex(d):
    h = R.randint(-5, 6)
    k = R.randint(-9, 9)
    a = R.choice([1, 2, 3])
    b, c = -2 * a * h, a * h * h + k
    def t(v, var):
        return ("" if v == 0 else (f" + {v}{var}" if v > 0 else f" − {-v}{var}"))
    lead = "" if a == 1 else str(a)
    return grid(f"The function g is defined by g(x) = {lead}x²{t(b, 'x')}{t(c, '')}. For what value of x does g(x) reach its minimum?", h)


def m_intercept(d):
    a, b = R.choice([2, 3, 4, 5]), R.choice([2, 3, 4, 6])
    c = a * b * R.randint(1, 4)
    return single(f"The graph of {a}x + {b}y = {c} crosses the y-axis at the point (0, k). What is the value of k?", num(Fraction(c, b)), [num(Fraction(c, a)), c, num(Fraction(-c, b))])


def m_growth(d):
    p0, r, n = R.choice([500, 800, 1000, 2000]), R.choice([2, 3]), R.choice([2, 3])
    return single(f"A population of bacteria starts at {p0:,} and is multiplied by {r} every hour. What will the population be after {n} hours?",
                  f"{p0 * r ** n:,}", [f"{p0 * r * n:,}", f"{p0 + r * n:,}", f"{p0 * r ** (n + 1):,}"])


# Qiyin savollar
def h_no_solution(d):
    a, b = R.randint(2, 5), R.randint(2, 6)
    k = a * b
    return grid(f"In the system below, k is a constant.\n{a}x + y = 7\n{k}x + {b}y = 20\nFor what value of k does the system have no solution?", k)


def h_discriminant(d):
    b = R.choice([4, 6, 8, 10])
    c = b * b // 4
    return single(f"For what value of c does the equation x² + {b}x + c = 0 have exactly one real solution?", c, [b, 2 * b, c + b])


def h_circle_eq(d):
    h, k, r = R.randint(-5, 5), R.randint(-5, 5), R.randint(2, 7)
    D, E, F = -2 * h, -2 * k, h * h + k * k - r * r
    def t(v, var):
        return ("" if v == 0 else (f" + {v}{var}" if v > 0 else f" − {-v}{var}"))
    return grid(f"The equation of a circle in the xy-plane is x² + y²{t(D, 'x')}{t(E, 'y')}{t(F, '')} = 0. What is the radius of the circle?", r)


def h_exp_percent(d):
    r = R.choice([4, 5, 6, 8])
    return single(f"The value of an investment is modeled by V(t) = 1,200(1.0{r})^t, where t is the number of years. Which statement best describes the model?",
                  f"The value increases by {r}% each year.", [f"The value increases by ${r} each year.", f"The value increases by {r * 10}% each year.", f"The value decreases by {r}% each year."])


def h_trig(d):
    a, b, c = R.choice([(3, 4, 5), (5, 12, 13), (8, 15, 17), (7, 24, 25)])
    f = Fraction(a, c)
    return grid(f"In right triangle ABC, angle C is the right angle, BC = {a}, AC = {b}, and AB = {c}. What is the value of sin A?", *frac_accept(f))


def h_compose(d):
    a, b, c = R.randint(2, 4), R.randint(-5, 5), R.randint(1, 4)
    x = R.randint(-2, 3)
    g = x * x + c
    v = a * g + b
    sb = f"+ {b}" if b >= 0 else f"− {-b}"
    return grid(f"f(x) = {a}x {sb} and g(x) = x² + {c}. What is the value of f(g({x}))?", v)


def h_rational(d):
    n = R.randint(3, 9)
    return grid(f"If (x² − {n * n})/(x − {n}) = {2 * n + 3} and x ≠ {n}, what is the value of x?", n + 3)


def h_cylinder(d):
    r, h = R.randint(2, 6), R.randint(3, 10)
    return single(f"A right circular cylinder has a radius of {r} and a height of {h}. What is its volume?", f"{r * r * h}π", [f"{2 * r * h}π", f"{r * h}π", f"{2 * r * r * h}π"])


def h_sd(d):
    return single("Data set A: 10, 10, 10, 10, 10\nData set B: 2, 6, 10, 14, 18\nWhich statement about the two data sets is true?",
                  "They have the same mean, and set B has a greater standard deviation.",
                  ["They have the same mean and the same standard deviation.", "Set A has a greater mean than set B.", "Set A has a greater standard deviation than set B."])


def h_abs(d):
    a, b = R.randint(2, 9), R.randint(1, 6)
    return grid(f"What is the sum of all solutions to the equation |x − {a}| = {b}?", 2 * a)


def h_linear_model(d):
    m0, rate = R.choice([30, 45, 60]), R.choice([1.5, 2, 2.5])
    t = R.choice([4, 6, 8])
    return single(f"A candle is {m0} cm tall and burns at a constant rate of {num(rate)} cm per hour. Which equation gives the height h, in centimeters, after t hours?",
                  f"h = {m0} − {num(rate)}t", [f"h = {num(rate)} − {m0}t", f"h = {m0} + {num(rate)}t", f"h = {m0}t − {num(rate)}"])


def h_percent_twice(d):
    p = R.choice([10, 20, 25])
    f = (100 + p) * (100 - p) / 100
    return single(f"A price is increased by {p}% and then the new price is decreased by {p}%. The final price is what percent of the original price?", f"{f:g}%", ["100%", f"{100 - p}%", f"{100 + p / 2:g}%"])


def h_quad_vertex_form(d):
    h, k = R.randint(1, 5), R.randint(-8, 8)
    return single(f"The graph of y = (x − {h})² {'+' if k >= 0 else '−'} {abs(k)} is a parabola. What are the coordinates of its vertex?",
                  f"({h}, {k})", [f"({-h}, {k})", f"({h}, {-k})" if k != 0 else f"({h}, 1)", f"({k}, {h})" if k != h else f"(0, {k})"])


def h_sample(d):
    n, y = R.choice([200, 250, 400]), R.choice([30, 45, 60])
    tot = R.choice([5000, 8000, 12000])
    return grid(f"In a random sample of {n} students at a university, {y} said they cycle to class. Based on the sample, about how many of the university's {tot:,} students would be expected to cycle to class?", tot * y // n)


EASY_M = [m_percent, m_linear, m_tri_area, m_ratio, m_convert, m_circle, m_mean, m_median, m_cost, m_pyth, m_prob,
          m_distribute, m_slope, m_eval, m_exp, m_percent, m_linear, m_ineq, m_ratio, m_cost, m_mean, m_tri_area]
MID_M = [m_linear, m_slope, m_eval, m_percent, m_pct_change, m_system, m_cost, m_ineq, m_mean, m_median, m_tri_area,
         m_pyth, m_quad_sum, m_exp, m_ratio, m_circle, m_prob, m_distribute, m_vertex, m_intercept, m_growth, m_system]
HARD_M = [h_no_solution, h_discriminant, h_circle_eq, h_exp_percent, h_trig, h_compose, h_rational, h_cylinder, h_sd, h_abs,
          h_linear_model, h_percent_twice, h_quad_vertex_form, h_sample, m_system, m_quad_sum, m_vertex, m_pct_change,
          m_growth, m_intercept, h_trig, h_circle_eq]


SEEN = set()


def gen(f, d):
    """Generator savoli; takrorlangan matn yoki variantlar mos kelmasa — qayta."""
    for _ in range(50):
        try:
            q = f(d)
        except AssertionError:
            continue
        if q["text"] in SEEN:
            continue
        SEEN.add(q["text"])
        return q
    raise RuntimeError(f.__name__)


def build():
    def rw(items):
        return [single(t, c, w) for t, c, w in items]

    mods = [
        ("rw1", "Reading and Writing — 1-modul", "rw", 1, "", 32, rw(RW_M1)),
        ("rw2e", "Reading and Writing — 2-modul (oson)", "rw", 2, "easy", 32, rw(RW_EASY)),
        ("rw2h", "Reading and Writing — 2-modul (qiyin)", "rw", 2, "hard", 32, rw(RW_HARD)),
        ("m1", "Math — 1-modul", "math", 1, "", 35, [gen(f, 1) for f in MID_M]),
        ("m2e", "Math — 2-modul (oson)", "math", 2, "easy", 35, [gen(f, 0) for f in EASY_M]),
        ("m2h", "Math — 2-modul (qiyin)", "math", 2, "hard", 35, [gen(f, 2) for f in HARD_M]),
    ]
    intro = {
        "rw": "Har savoldagi matnni o'qing va eng to'g'ri javobni tanlang. Barcha savollar bitta to'g'ri javobga ega.",
        "math": "Kalkulyatordan foydalanish mumkin. Yozma javobli savollarda faqat sonni kiriting (kasr yoki o'nli son).",
    }
    sections, questions = [], []
    for sid, title, skill, mod, route, mins, qs in mods:
        assert len(qs) == (27 if skill == "rw" else 22), (sid, len(qs))
        sec = {"id": sid, "title": title, "skill": skill, "count": len(qs), "minutes": mins, "module": mod}
        if route:
            sec["route"] = route
        if mod == 1:
            sec["intro"] = intro[skill]
        sections.append(sec)
        for q in qs:
            q["id"] = f"q{len(questions) + 1}"
            questions.append(q)
    return {
        "id": "sat-full-1",
        "category": "sat",
        "subject": "Ingliz tili va Matematika",
        "level": "To'liq imtihon",
        "minutes": 134,
        "format": "sat",
        "title": "SAT Practice Test 1 (to'liq, moslashuvchan)",
        "desc": "Digital SAT tuzilmasidagi to'liq mashq imtihoni: Reading and Writing (2 × 27 savol, 32 daqiqadan) va Math (2 × 22 savol, 35 daqiqadan) — jami 98 savol, 134 daqiqa. "
                "2-modul 1-modul natijasiga qarab oson yoki qiyin beriladi. Ball 400–1600; 10+ o'quvchi topshirgach savollar qiyinligi natijalardan hisoblanadi (Rasch). "
                "Savollar original (TestAI), rasmiy College Board testi emas.",
        "sections": sections,
        "questions": questions,
    }


if __name__ == "__main__":
    out = os.path.join(os.path.dirname(__file__), "..", "backend", "catalog", "sat-full-1.json")
    item = build()
    with open(out, "w", encoding="utf-8") as f:
        json.dump(item, f, ensure_ascii=False, indent=1)
    print(len(item["questions"]), "savol ->", os.path.normpath(out))
