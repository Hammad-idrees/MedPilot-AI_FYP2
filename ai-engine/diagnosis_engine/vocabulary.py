"""The diseases the model covers and the symptoms it understands.

Each symptom has regular-expression patterns, written for the normalised text the matcher produces (lower case,
apostrophes removed, typos corrected), in English and common Roman Urdu. `implies` adds more general symptoms
("high fever" is also "fever"). The patterns were written from clinical vocabulary and from a development sample
of the Symptom2Disease sentences (the first 20 of each disease); the other sentences were not read while writing
them, so the matcher can be evaluated on text it was not tuned on.
"""
from __future__ import annotations


def gap(words: int) -> str:
    """Up to `words` words between two parts of a pattern ("muscles are really sore")."""
    return rf"\W+(?:\w+\W+){{0,{words}}}"


DISEASES: list[dict] = [
    {"id": "dengue", "label": "Dengue fever"},
    {"id": "malaria", "label": "Malaria"},
    {"id": "typhoid", "label": "Typhoid (enteric fever)"},
    {"id": "tuberculosis", "label": "Pulmonary tuberculosis"},
    {"id": "pneumonia", "label": "Pneumonia"},
    {"id": "viral_hepatitis", "label": "Acute viral hepatitis"},
    {"id": "uti", "label": "Urinary tract infection"},
    {"id": "gastroenteritis", "label": "Acute gastroenteritis"},
    {"id": "common_cold", "label": "Common cold / viral upper respiratory infection"},
    # added in the second version (itachi + Symptom2Disease)
    {"id": "chickenpox", "label": "Chickenpox (varicella)"},
    {"id": "asthma", "label": "Bronchial asthma"},
    {"id": "gerd", "label": "Gastro-oesophageal reflux disease (GERD)"},
    {"id": "peptic_ulcer", "label": "Peptic ulcer disease"},
    {"id": "migraine", "label": "Migraine"},
    {"id": "allergy", "label": "Allergic rhinitis / allergy"},
    # added in the second version (DDXPlus)
    {"id": "influenza", "label": "Influenza"},
    {"id": "bronchitis", "label": "Acute bronchitis"},
    {"id": "pharyngitis", "label": "Viral pharyngitis (sore throat)"},
    {"id": "sinusitis", "label": "Acute sinusitis"},
]
DISEASE_IDS = [d["id"] for d in DISEASES]
DISEASE_LABELS = {d["id"]: d["label"] for d in DISEASES}

URINE = r"(?:urine|pee|peeing|urinating|urination)"
SPUTUM = r"(?:sputum|phlegm|mucus|mucous|mucous)"
FEVER_WORD = r"(?:fever|temperature|temperatures)"

SYMPTOMS: list[dict] = [
    # ---- fever and general
    {"id": "fever", "label": "Fever", "patterns": [
        r"fevers?", r"feverish", FEVER_WORD, r"pyrexia", r"febrile", r"bukh?aa?r", r"on fire", r"boiling( over)?"]},
    {"id": "fever_high", "label": "High fever", "implies": ["fever"], "patterns": [
        rf"high( grade)? {FEVER_WORD}",
        rf"(?:very|extremely|really|quite) high {FEVER_WORD}",
        rf"{FEVER_WORD} (?:is |has been |was )?(?:really |very |quite |extremely |so |also |is )*(?:high|severe)",
        rf"severe {FEVER_WORD}", r"fever( is)? through the roof", r"hyperpyrexia", r"tez bukh?aa?r"]},
    {"id": "fever_low", "label": "Low-grade fever", "implies": ["fever"], "patterns": [
        rf"(?:mild|low|slight|low grade) (?:grade )?{FEVER_WORD}", r"halka bukh?aa?r"]},
    {"id": "chills", "label": "Chills / rigors", "patterns": [
        r"chills?", r"chilly", r"shiver\w*", r"rigou?rs?", r"trembl\w*",
        r"(?:feel|feeling|felt) (?:really |very |so |incredibly |constantly )?cold",
        r"cant (?:seem to )?get warm", r"trouble warming up", r"shaking (?:with|from)", r"kap ?kapi", r"thand lag\w*"]},
    {"id": "sweating", "label": "Sweating", "patterns": [
        r"sweat\w*", r"perspir\w*", r"drenched", r"pasee?na"]},
    {"id": "fatigue", "label": "Fatigue / weakness", "patterns": [
        r"fatigue\w*", r"tired\w*", r"exhaust\w*", r"weak(?:ness)?", r"worn out", r"drained", r"letharg\w*",
        r"(?:no|lack|lacking|dont have any|without) energy", r"run down", r"weariness", r"kamzori", r"thakaa?n"]},
    {"id": "malaise", "label": "Malaise (feeling unwell)", "patterns": [
        r"malaise", r"not feeling well", r"dont feel well", r"not well", r"feel(?:ing)? (?:really |very |quite |extremely |generally |kind of |so )?(?:unwell|ill|crummy|miserable|poorly|sick(?! to))",
        r"really sick", r"uneasy", r"feeling of unease"]},
    {"id": "headache", "label": "Headache", "patterns": [
        r"head ?aches?", r"head\w*" + gap(2) + r"(?:killing|throbbing|hurts|hurting|aching|pounding|pain)",
        r"pressure in (?:my )?head", r"sir (?:mein |me )?dard", r"sar dard"]},
    {"id": "toxic_look", "label": "Toxic look (typhoid facies)", "patterns": [
        r"toxic (?:look|appearance|looking)", r"looks? toxic", r"typhoid (?:facies|state)", r"typhos"]},

    # ---- dengue-type pains and skin
    {"id": "pain_behind_the_eyes", "label": "Pain behind the eyes", "patterns": [
        r"(?:pain|ache|aching|pressure) behind (?:the |my )?eyes?", r"retro ?orbital( pain)?", r"eyes? (?:pain|ache)"]},
    {"id": "joint_pain", "label": "Joint pain", "patterns": [
        r"joints?" + gap(3) + r"(?:pain\w*|ache\w*|hurt\w*)", r"(?:pain|ache) in (?:my |the )?joints", r"arthralgia",
        r"jo(?:r|d)on (?:mein |me )?dard"]},
    {"id": "muscle_pain", "label": "Muscle / body aches", "patterns": [
        r"muscle\w*" + gap(4) + r"(?:pain\w*|ache\w*|hurt\w*|sore\w*|discomfort)", r"muscular (?:pain|ache)", r"myalgia",
        r"body ?(?:ache|aches|pain|pains)", r"muscle soreness", r"badan (?:mein |me )?dard", r"jism (?:mein |me )?dard"]},
    {"id": "back_pain", "label": "Back pain", "patterns": [
        r"back" + gap(2) + r"(?:pain\w*|ache\w*|hurt\w*)", r"backache", r"pain in (?:my )?(?:lower )?back", r"kamar (?:mein |me )?dard"]},
    {"id": "skin_rash", "label": "Skin rash", "patterns": [r"rash\w*", r"skin (?:eruption|lesion)s?", r"daane"]},
    {"id": "red_spots_over_body", "label": "Red spots on the body", "patterns": [
        r"red (?:spots|dots|patches|marks)", r"(?:spots|dots)" + gap(4) + r"red", r"petechia\w*"]},
    {"id": "itching", "label": "Itching", "patterns": [r"itch\w*", r"scratch(?:y|ing)", r"prurit\w*", r"kh?arish"]},

    # ---- gastrointestinal
    {"id": "nausea", "label": "Nausea", "patterns": [
        r"nause\w*", r"queasy", r"sick to (?:my )?stomach", r"urge to vomit\w*", r"feel like vomit\w*", r"ji matla\w*", r"matli"]},
    {"id": "vomiting", "label": "Vomiting", "patterns": [
        r"vomit\w*", r"throw\w* up", r"emesis", r"ult(?:i|ian|iyan|ee)", r"qay"]},
    {"id": "loss_of_appetite", "label": "Loss of appetite", "patterns": [
        r"(?:loss of|lost|losing|no|poor|decreased|reduced|lack of) (?:my |all |all my |of )?appetite", r"lost my appetite",
        r"appetite (?:is )?(?:gone|poor|low|reduced)", r"anorexia", r"(?:cant|unable to|havent been able to) eat\w*",
        r"bh?ook (?:nahi|nai|kam|nahin)"]},
    {"id": "abdominal_pain", "label": "Abdominal pain", "patterns": [
        r"(?:abdom\w*|belly|stomach|tummy|epigastri\w*)" + gap(3) + r"(?:pain\w*|ache\w*|cramp\w*|hurt\w*|discomfort)",
        r"stomach ?aches?", r"belly ?aches?", r"(?:pain|ache|cramps?) in (?:my |the )?(?:lower )?(?:abdomen|belly|stomach|tummy|abdominal)",
        r"pet (?:mein |me )?dard"]},
    {"id": "diarrhoea", "label": "Diarrhoea", "patterns": [
        r"diarr?h?o?ea\w*", r"loose (?:motions?|stools?)", r"watery (?:stools?|motions?)", r"dast"]},
    {"id": "constipation", "label": "Constipation", "patterns": [r"constipat\w*", r"qabz\w*"]},
    {"id": "dehydration", "label": "Dehydration", "patterns": [
        r"dehydrat\w*", r"(?:trouble|difficult\w*) (?:keeping|staying) hydrated", r"dry mouth", r"(?:very|excessively) thirsty",
        r"excessive thirst", r"paa?ni ki kami"]},
    {"id": "sunken_eyes", "label": "Sunken eyes", "patterns": [r"sunken eyes?", r"eyes? (?:are |look )?sunken"]},

    # ---- liver
    {"id": "yellowish_skin", "label": "Yellow skin (jaundice)", "patterns": [
        r"(?:skin|body)" + gap(6) + r"yellow\w*", r"yellow\w* (?:skin|rash|colou?r)", r"jaundice\w*", r"yellowness",
        r"pee?li?ya", r"yarqan"]},
    {"id": "yellowing_of_eyes", "label": "Yellow eyes", "patterns": [
        r"yellow\w* (?:of )?(?:the )?eyes?", r"eyes?" + gap(3) + r"yellow\w*", r"icterus", r"aankh\w* (?:peeli|pili)"]},
    {"id": "dark_urine", "label": "Dark urine", "patterns": [
        r"(?:dark|black|brown|cola|tea colou?red) (?:colou?red )?" + URINE, URINE + gap(3) + r"(?:dark|black|brown|cola|yellow)",
        r"choluria"]},

    # ---- respiratory
    {"id": "cough", "label": "Cough", "patterns": [r"cough\w*", r"kh?aa?n?si", r"khans\w*"]},
    {"id": "phlegm", "label": "Phlegm / sputum", "patterns": [
        SPUTUM, r"(?:productive|wet)(?= cough)", r"gunk\w*", r"junk", r"bal?gh?am"]},
    {"id": "rusty_sputum", "label": "Rusty / brown sputum", "implies": ["phlegm"], "patterns": [
        r"rust\w*", r"(?:brown\w*|reddish|dark) (?:colou?red )?" + SPUTUM, SPUTUM + gap(8) + r"(?:brown\w*|rust\w*|reddish|dark)"]},
    {"id": "blood_in_sputum", "label": "Blood in sputum", "patterns": [
        r"(?:blood|bloody|blood stained) (?:in )?(?:the )?(?:sputum|phlegm|cough)", r"cough\w* (?:up )?blood", r"ha?emoptysis",
        r"kh?oon (?:wali )?kh?aa?n?si"]},
    {"id": "chest_pain", "label": "Chest pain", "patterns": [
        r"chest" + gap(3) + r"(?:pain\w*|ache\w*|hurt\w*|tight\w*|discomfort)", r"(?:pain|ache|hurts?|pains) in (?:my |the )?chest",
        r"seen?e (?:mein |me )?dard"]},
    {"id": "breathlessness", "label": "Breathlessness", "patterns": [
        r"(?:short(?:ness)? of|out of|catch(?:ing)?(?: my)?|trouble|difficult\w*|hard time|problems?) breath\w*",
        r"breathless\w*", r"(?:difficulty|trouble|problems?|hard time|difficult) (?:in )?breathing",
        r"breathing (?:has been |is )?(?:difficult|challenging|hard)", r"dyspno\w*", r"wheez\w*",
        r"sa?a?ns (?:phool\w*|phul\w*|lene mein)"]},
    {"id": "fast_heart_rate", "label": "Fast heart rate / palpitations", "patterns": [
        r"(?:heart|pulse)\w*" + gap(4) + r"(?:fast|racing|rapid\w*|pounding|thumping|million miles)", r"palpitat\w*",
        r"(?:fast|rapid|racing|high) (?:heart ?(?:rate|beat)|pulse)",
        r"tachycard\w*", r"dil (?:ki dhadkan|tez)"]},
    {"id": "weight_loss", "label": "Weight loss", "patterns": [
        r"(?:lost|losing|loss of) (?:a lot of |some |much )?weight", r"weight loss", r"weight (?:has )?(?:dropped|decreased|reduced)",
        r"wazan (?:kam|ghat)\w*"]},
    {"id": "swelled_lymph_nodes", "label": "Swollen lymph nodes", "patterns": [
        r"(?:swollen|swelled|enlarged|bloated|puffy) (?:lymph )?(?:nodes|glands)", r"lymph nodes?" + gap(4) + r"(?:swollen|swelled|enlarged|bloated|bigger)",
        r"lymphadenopathy", r"(?:neck|glands?)" + gap(4) + r"(?:swollen|swelled|puffy|bloated)", r"bumps on (?:my )?neck",
        r"swelling in (?:my )?(?:lymph nodes|neck|glands)", r"gilti\w*"]},

    # ---- upper respiratory
    {"id": "continuous_sneezing", "label": "Sneezing", "patterns": [r"sneez\w*", r"chee?nk\w*"]},
    {"id": "runny_nose", "label": "Runny nose", "patterns": [
        r"runny nose", r"(?:nose|nostrils?)" + gap(3) + r"(?:running|runny|dripping)", r"rhinorrh\w*",
        r"(?:stuff|gunk\w*|junk|mucus) (?:coming out of|flowing out of|in) (?:my )?nose", r"naak (?:beh|bah)\w*", r"nazla"]},
    {"id": "congestion", "label": "Nasal congestion", "patterns": [
        r"congest\w*", r"(?:stuffy|blocked|stuffed) (?:nose|sinuses?)", r"(?:nose|sinuses?)" + gap(3) + r"(?:stuffy|blocked|congested)",
        r"naak band"]},
    {"id": "sinus_pressure", "label": "Sinus pressure", "patterns": [
        r"sinus\w* (?:pressure|pain|headache)", r"pressure in (?:my )?(?:sinus\w*|face)"]},
    {"id": "throat_irritation", "label": "Sore throat", "patterns": [
        r"sore throat", r"throat" + gap(4) + r"(?:sore|scratchy|itchy|irritat\w*|hurt\w*|painful|uncomfortable|pain)",
        r"(?:pain|irritation) in (?:my )?throat", r"pharyngitis", r"gala (?:kharaa?b|dard)", r"gale (?:mein |me )?dard"]},
    {"id": "redness_of_eyes", "label": "Red eyes", "patterns": [
        r"(?:red|reddish|bloodshot|pink) eyes?", r"eyes?" + gap(4) + r"(?:red|bloodshot)", r"conjunctiv\w*", r"aankh\w* (?:lal|surkh)"]},
    {"id": "loss_of_smell", "label": "Loss of smell", "patterns": [
        r"(?:loss of|lost|no|cant|cannot) (?:my )?(?:sense of )?smell", r"anosmia"]},

    # ---- urinary
    {"id": "burning_micturition", "label": "Burning / painful urination", "patterns": [
        r"(?:burn\w*|pain\w*|sting\w*) (?:sensation )?(?:when|while|during|on|in|with) (?:i )?(?:my )?" + URINE,
        r"dysuria", r"(?:painful|burning) (?:urination|micturition|pee)", r"(?:peshab|pishab) (?:mein |me )?jalan"]},
    {"id": "continuous_feel_of_urine", "label": "Frequent / urgent urination", "patterns": [
        r"(?:urge|urges|need|desire|cravings) to (?:urinate|pee)", r"frequen(?:t|cy) (?:of )?(?:urination|urinating)",
        r"urgency", r"(?:cant|cannot) (?:seem to )?(?:hold|control) (?:my )?(?:pee|urine|urges)",
        r"(?:no|little|almost no) control (?:on|over) (?:my )?(?:peeing|pee|bladder|urine)",
        r"(?:go|going) (?:to )?the bathroom all the time", r"(?:urinate|pee) (?:frequently|a lot|often)",
        r"bar bar (?:peshab|pishab)"]},
    {"id": "bladder_discomfort", "label": "Bladder / pelvic discomfort", "patterns": [
        r"bladder" + gap(3) + r"(?:pain\w*|discomfort|pressure|full)", r"pain (?:in|near) (?:my )?(?:bladder|pelvi\w*)",
        r"pelvic (?:pain|discomfort|pressure|region)", r"(?:cant|cannot) (?:seem to )?empty (?:my )?bladder"]},
    {"id": "foul_smell_of_urine", "label": "Foul-smelling urine", "patterns": [
        r"(?:foul|bad|strong|unpleasant|unfathomable)" + gap(2) + r"(?:smell\w*|scent|odou?r)\w*" + gap(3) + URINE,
        URINE + gap(8) + r"(?:smell\w*|scent|odou?r)", r"smelly " + URINE]},
    {"id": "blood_in_urine", "label": "Blood in urine", "patterns": [
        r"(?:blood|bloody)" + gap(2) + URINE, URINE + gap(4) + r"(?:bloody|blood)", r"ha?ematuria"]},
    {"id": "cloudy_urine", "label": "Cloudy urine", "patterns": [
        r"(?:cloudy|hazy|turbid|murky)" + gap(2) + URINE, URINE + gap(3) + r"(?:cloudy|hazy|turbid)"]},

    # ---- added with the second set of diseases (gut, head, allergy, airways)
    {"id": "heartburn", "label": "Heartburn / acid reflux", "patterns": [
        r"heart ?burn", r"acidity", r"acid reflux", r"reflux", r"sour (?:or bitter )?(?:taste|aftertaste)", r"bitter (?:taste|aftertaste)",
        r"burn\w* (?:sensation )?(?:in|up into) (?:my )?(?:throat|chest|upper abdomen|stomach)", r"(?:food|acid) (?:or acid )?backing up",
        r"tezabiyat", r"seen?e (?:mein |me )?jalan"]},
    {"id": "indigestion", "label": "Indigestion", "patterns": [
        r"indigestion", r"dyspepsia", r"(?:trouble|difficulty|problems?) digesting", r"(?:feeling of )?fullness", r"uneas\w* after eating",
        r"worse after eating", r"bad ?hazmi", r"badhazmi"]},
    {"id": "belching_bloating", "label": "Bloating / belching / gas", "patterns": [
        r"belch\w*", r"burp\w*", r"bloat\w*", r"(?:passage of )?gas(?:es)?\b", r"flatulen\w*", r"pet (?:mein |me )?gas", r"pait (?:mein |me )?gas"]},
    {"id": "difficulty_swallowing", "label": "Difficulty swallowing", "patterns": [
        r"(?:difficult\w*|trouble|hard|problems?) (?:in )?swallow\w*", r"dysphagia", r"food (?:gets|getting|got) (?:stuck|caught)",
        r"lump in (?:my )?throat", r"(?:painful|pain on) swallow\w*"]},
    {"id": "mouth_ulcers", "label": "Mouth ulcers", "patterns": [
        r"(?:mouth|tongue) (?:ulcers?|sores?)", r"ulcers? (?:on|in) (?:my )?(?:tongue|mouth)", r"chhal[ae]y?"]},
    {"id": "gi_bleeding", "label": "Black stools or vomiting blood", "patterns": [
        r"(?:black|tarry|dark|coal) (?:and tarry )?stools?", r"tarry", r"blood (?:in|with) (?:my )?(?:stool|stools|vomit|poo)",
        r"bloody stools?", r"vomit\w* (?:up )?blood", r"blood in (?:the )?vomit", r"(?:coffee ground|coffee bean)", r"mela?ena", r"ha?ematemesis",
        r"kh?oon (?:ki )?ult(?:i|ee)"]},
    {"id": "visual_disturbance", "label": "Blurred or disturbed vision", "patterns": [
        r"(?:blurr\w*|hazy|distorted|impaired|double) (?:and distorted )?(?:vision|eyesight)", r"vision\W+(?:\w+\W+){0,3}(?:blurr\w*|hazy|distorted|chang\w*|problem\w*)",
        r"visual (?:disturbance|disruption)\w*", r"eyesight (?:problems?|difficult\w*)", r"(?:change|trouble|problems?) (?:in|with) (?:my )?(?:vision|eyesight)",
        r"seeing things (?:as )?distorted", r"(?:flashing )?lights? before (?:my )?eyes", r"dhundla"]},
    {"id": "excessive_hunger", "label": "Excessive hunger", "patterns": [
        r"(?:excessive\w*|always|constant\w*|persist\w*|gnawing) hung\w*", r"hungry (?:even )?after eating", r"excessively hungry", r"polyphagia"]},
    {"id": "stiff_neck", "label": "Stiff neck", "patterns": [
        r"stiff neck", r"neck (?:is |feels )?stiff\w*", r"neck stiffness", r"(?:cannot|cant) (?:turn|bend) (?:my )?(?:head|neck)", r"gardan (?:akar|akri)"]},
    {"id": "mood_change", "label": "Irritability or low mood", "patterns": [
        r"depress\w*", r"irritab\w*", r"irritated(?! (?:eyes|throat|skin))", r"grumpy", r"gloomy", r"mood (?:swings?|changes?)"]},
    {"id": "watery_eyes", "label": "Watery or itchy eyes", "patterns": [
        r"(?:watery|watering|teary|itchy|runny) eyes?", r"eyes?\W+(?:\w+\W+){0,4}(?:water\w*|itch\w*|runny|teary)", r"aankh\w* (?:se )?pani"]},
    {"id": "facial_swelling", "label": "Swelling of the face or lips", "patterns": [
        r"(?:face|facial|lips?|eyelids?)\W+(?:\w+\W+){0,4}(?:swell\w*|puff\w*)", r"swell\w* (?:on|of|in|around|near) (?:my |the )?(?:face|lips?|eyes)",
        r"puffy (?:eyes|face|lips)", r"(?:lips?|face) (?:puff|swell)\w*", r"chehr\w* (?:pe |par )?soojan"]},
    {"id": "hoarse_voice", "label": "Hoarse voice", "patterns": [r"hoars\w*", r"(?:lost|losing) (?:my )?voice", r"voice\W+(?:\w+\W+){0,3}(?:changed|deeper|softer|hoarse)", r"aawaz baith"]},
]
SYMPTOM_IDS = [s["id"] for s in SYMPTOMS]
SYMPTOM_LABELS = {s["id"]: s["label"] for s in SYMPTOMS}

# When two different symptoms match overlapping text, the first wins over the listed ones:
# "my throat is itchy" is a sore throat, not itching; "a yellow rash" is jaundice, not a rash;
# "an urge to vomit" is nausea, not vomiting.
SUPPRESSES = {
    "throat_irritation": ["itching"],
    "yellowish_skin": ["skin_rash"],
    "nausea": ["vomiting"],
    # "itchy eyes" is an eye symptom, not itching of the skin; "black stools" are not diarrhoea; "vomiting blood" is GI bleeding
    "watery_eyes": ["itching", "redness_of_eyes"],
    "gi_bleeding": ["vomiting", "diarrhoea", "dark_urine"],
    # "burning in the throat" (reflux) is not a sore throat
    "heartburn": ["throat_irritation"],
}

# Words the matcher may correct a misspelling towards ("apetite" -> "appetite"). Pattern words are added automatically.
EXTRA_WORDS = [
    "appetite", "vomiting", "headache", "headaches", "diarrhea", "diarrhoea", "temperature", "temperatures", "nausea",
    "constipation", "abdominal", "stomach", "urine", "urinate", "urination", "cloudy", "sneezing", "coughing", "phlegm",
    "sputum", "breathing", "shivering", "sweating", "perspiring", "fatigue", "exhausted", "itching", "itchy", "yellow",
    "jaundice", "muscles", "joints", "swollen", "burning", "bladder", "frequently", "chills", "fever", "rashes",
    "breathlessness", "dehydrated", "dehydration", "weakness", "tiredness", "palpitations", "congestion", "throat",
    "haemoptysis", "hemoptysis", "haematuria", "hematuria", "diarrhoea",
    "heartburn", "indigestion", "swallowing", "bloating", "belching", "vision", "eyesight", "hungry", "irritable", "depressed",
    "swelling", "hoarse", "ulcers", "tongue", "stools",
]
