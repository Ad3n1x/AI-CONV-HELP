"""Text -> feature strings. MUST stay identical to `features()` in emotion-engine.js.

test/engine.test.js proves that the two implementations agree on real samples.
"""
import re

TOKEN = re.compile(r"[a-z0-9]+(?:'[a-z]+)?|[!?]+|\.\.+|[\u2600-\u27bf\U0001f300-\U0001faff]")
NEGATORS = {
    "not", "no", "never", "without", "cannot", "cant", "dont", "didnt", "doesnt", "isnt", "wasnt",
    "arent", "werent", "wont", "wouldnt", "couldnt", "shouldnt", "aint", "havent", "hasnt", "hadnt",
    "hardly", "nothing", "none",
}
SCOPE_END = {"but", "though", "although", "because", "and", "so", "just"}
# Words that name a group of people must never be evidence of an emotion: Reddit
# training data associates some of them with hostility, which would be bias here.
IDENTITY = set("""
gay gays lesbian lesbians queer trans transgender bi bisexual straight homo lgbt lgbtq
black blacks white whites asian asians african africans american americans indian indians
chinese mexican mexicans russian russians arab arabs european nigerian nigerians igbo yoruba hausa
muslim muslims islam islamic christian christians christianity catholic catholics jew jews jewish
hindu hindus atheist atheists religion religious
man men woman women male males female females boy boys girl girls guy guys dude lady ladies
liberal liberals conservative conservatives republican republicans democrat democrats
autistic autism disabled fat old immigrant immigrants feminist feminists race racial
name
""".split())


def normalize(text):
    text = text.lower().replace("\u2019", "'").replace("\u2018", "'")
    text = re.sub(r"\[(name|religion)\]", " ", text)
    return re.sub(r"(.)\1{2,}", r"\1\1", text)


def tokens(text):
    return [m.group(0) for m in TOKEN.finditer(normalize(text))]


def is_negator(token):
    return token in NEGATORS or token.endswith("n't")


def features(text, negation=True, chars=True):
    out = []
    toks = tokens(text)
    n = len(toks)
    word = [bool(re.match(r"[a-z0-9]", t)) for t in toks]
    skip = [t.split("'")[0] in IDENTITY for t in toks]
    for size in (1, 2, 3):
        for i in range(n - size + 1):
            if not any(skip[i:i + size]):
                out.append(" ".join(toks[i:i + size]))
    if chars:
        for i, t in enumerate(toks):
            if not word[i] or skip[i]:
                continue
            padded = "<" + t + ">"
            for size in (3, 4, 5):
                for j in range(len(padded) - size + 1):
                    out.append("#" + padded[j:j + size])
    if negation:
        left = 0
        for i, t in enumerate(toks):
            if is_negator(t):
                left = 4
            elif not word[i] or t in SCOPE_END:
                left = 0
            elif left:
                if not skip[i]:
                    out.append("!" + t)
                left -= 1
    return out
