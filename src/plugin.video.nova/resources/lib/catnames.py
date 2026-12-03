# -*- coding: utf-8 -*-
"""V9.4.1 names (he / en / ru) of the open-catalogue facet codes: genre codes (src/tools/catalog/genre_map.json),
ISO 3166-1 alpha-2 countries and ISO 639-1 languages. The web uses Intl.DisplayNames; Kodi's Python has none, so
this table covers the codes the index uses most; an unknown code shows the code itself (never a guess)."""

GENRES = {
    'action': (u'אקשן', 'Action', u'Боевик'), 'adventure': (u'הרפתקאות', 'Adventure', u'Приключения'),
    'animation': (u'אנימציה', 'Animation', u'Мультфильм'), 'comedy': (u'קומדיה', 'Comedy', u'Комедия'),
    'crime': (u'פשע', 'Crime', u'Криминал'), 'documentary': (u'תיעודי', 'Documentary', u'Документальный'),
    'drama': (u'דרמה', 'Drama', u'Драма'), 'family': (u'משפחה', 'Family', u'Семейный'),
    'fantasy': (u'פנטזיה', 'Fantasy', u'Фэнтези'), 'history': (u'היסטוריה', 'History', u'История'),
    'horror': (u'אימה', 'Horror', u'Ужасы'), 'music': (u'מוזיקה', 'Music', u'Музыка'),
    'mystery': (u'מסתורין', 'Mystery', u'Детектив'), 'romance': (u'רומנטיקה', 'Romance', u'Мелодрама'),
    'scifi': (u'מדע בדיוני', 'Science fiction', u'Фантастика'), 'thriller': (u'מותחן', 'Thriller', u'Триллер'),
    'war': (u'מלחמה', 'War', u'Военный'), 'western': (u'מערבון', 'Western', u'Вестерн'),
    'tv_movie': (u'סרט טלוויזיה', 'TV movie', u'Телефильм'), 'kids': (u'ילדים', 'Kids', u'Детский'),
    'news': (u'חדשות', 'News', u'Новости'), 'reality': (u'ריאליטי', 'Reality', u'Реалити'),
    'soap': (u'אופרת סבון', 'Soap', u'Мыльная опера'), 'talk': (u'אירוח', 'Talk', u'Ток-шоу'),
    'biography': (u'ביוגרפיה', 'Biography', u'Биография'), 'sport': (u'ספורט', 'Sport', u'Спорт'),
    'musical': (u'מחזמר', 'Musical', u'Мюзикл'), 'superhero': (u'גיבורי על', 'Superhero', u'Супергерои'),
    'martial_arts': (u'אומנויות לחימה', 'Martial arts', u'Боевые искусства'), 'disaster': (u'אסון', 'Disaster', u'Катастрофа'),
    'short': (u'סרט קצר', 'Short', u'Короткометражка'), 'anime': (u'אנימה', 'Anime', u'Аниме'),
}

COUNTRIES = {
    'US': (u'ארצות הברית', 'United States', u'США'), 'GB': (u'בריטניה', 'United Kingdom', u'Великобритания'),
    'IL': (u'ישראל', 'Israel', u'Израиль'), 'RU': (u'רוסיה', 'Russia', u'Россия'), 'FR': (u'צרפת', 'France', u'Франция'),
    'DE': (u'גרמניה', 'Germany', u'Германия'), 'IT': (u'איטליה', 'Italy', u'Италия'), 'ES': (u'ספרד', 'Spain', u'Испания'),
    'JP': (u'יפן', 'Japan', u'Япония'), 'KR': (u'דרום קוריאה', 'South Korea', u'Южная Корея'),
    'KP': (u'צפון קוריאה', 'North Korea', u'КНДР'), 'CN': (u'סין', 'China', u'Китай'), 'HK': (u'הונג קונג', 'Hong Kong', u'Гонконг'),
    'TW': (u'טייוואן', 'Taiwan', u'Тайвань'), 'IN': (u'הודו', 'India', u'Индия'), 'CA': (u'קנדה', 'Canada', u'Канада'),
    'AU': (u'אוסטרליה', 'Australia', u'Австралия'), 'NZ': (u'ניו זילנד', 'New Zealand', u'Новая Зеландия'),
    'IE': (u'אירלנד', 'Ireland', u'Ирландия'), 'MX': (u'מקסיקו', 'Mexico', u'Мексика'), 'BR': (u'ברזיל', 'Brazil', u'Бразилия'),
    'AR': (u'ארגנטינה', 'Argentina', u'Аргентина'), 'CL': (u'צ\'ילה', 'Chile', u'Чили'), 'CO': (u'קולומביה', 'Colombia', u'Колумбия'),
    'PE': (u'פרו', 'Peru', u'Перу'), 'VE': (u'ונצואלה', 'Venezuela', u'Венесуэла'), 'CU': (u'קובה', 'Cuba', u'Куба'),
    'SE': (u'שוודיה', 'Sweden', u'Швеция'), 'NO': (u'נורווגיה', 'Norway', u'Норвегия'), 'DK': (u'דנמרק', 'Denmark', u'Дания'),
    'FI': (u'פינלנד', 'Finland', u'Финляндия'), 'IS': (u'איסלנד', 'Iceland', u'Исландия'), 'NL': (u'הולנד', 'Netherlands', u'Нидерланды'),
    'BE': (u'בלגיה', 'Belgium', u'Бельгия'), 'LU': (u'לוקסמבורג', 'Luxembourg', u'Люксембург'), 'CH': (u'שווייץ', 'Switzerland', u'Швейцария'),
    'AT': (u'אוסטריה', 'Austria', u'Австрия'), 'PT': (u'פורטוגל', 'Portugal', u'Португалия'), 'GR': (u'יוון', 'Greece', u'Греция'),
    'TR': (u'טורקיה', 'Turkey', u'Турция'), 'PL': (u'פולין', 'Poland', u'Польша'), 'CZ': (u'צ\'כיה', 'Czechia', u'Чехия'),
    'CS': (u'צ\'כוסלובקיה', 'Czechoslovakia', u'Чехословакия'), 'SK': (u'סלובקיה', 'Slovakia', u'Словакия'),
    'HU': (u'הונגריה', 'Hungary', u'Венгрия'), 'RO': (u'רומניה', 'Romania', u'Румыния'), 'BG': (u'בולגריה', 'Bulgaria', u'Болгария'),
    'RS': (u'סרביה', 'Serbia', u'Сербия'), 'HR': (u'קרואטיה', 'Croatia', u'Хорватия'), 'SI': (u'סלובניה', 'Slovenia', u'Словения'),
    'YU': (u'יוגוסלביה', 'Yugoslavia', u'Югославия'), 'UA': (u'אוקראינה', 'Ukraine', u'Украина'), 'BY': (u'בלארוס', 'Belarus', u'Беларусь'),
    'SU': (u'ברית המועצות', 'Soviet Union', u'СССР'), 'GE': (u'גאורגיה', 'Georgia', u'Грузия'), 'AM': (u'ארמניה', 'Armenia', u'Армения'),
    'AZ': (u'אזרבייג\'ן', 'Azerbaijan', u'Азербайджан'), 'KZ': (u'קזחסטן', 'Kazakhstan', u'Казахстан'),
    'UZ': (u'אוזבקיסטן', 'Uzbekistan', u'Узбекистан'), 'EE': (u'אסטוניה', 'Estonia', u'Эстония'), 'LV': (u'לטביה', 'Latvia', u'Латвия'),
    'LT': (u'ליטא', 'Lithuania', u'Литва'), 'DD': (u'מזרח גרמניה', 'East Germany', u'ГДР'), 'EG': (u'מצרים', 'Egypt', u'Египет'),
    'IR': (u'איראן', 'Iran', u'Иран'), 'IQ': (u'עיראק', 'Iraq', u'Ирак'), 'LB': (u'לבנון', 'Lebanon', u'Ливан'),
    'SY': (u'סוריה', 'Syria', u'Сирия'), 'JO': (u'ירדן', 'Jordan', u'Иордания'), 'PS': (u'פלסטין', 'Palestine', u'Палестина'),
    'SA': (u'ערב הסעודית', 'Saudi Arabia', u'Саудовская Аравия'), 'AE': (u'איחוד האמירויות', 'United Arab Emirates', u'ОАЭ'),
    'MA': (u'מרוקו', 'Morocco', u'Марокко'), 'TN': (u'תוניסיה', 'Tunisia', u'Тунис'), 'DZ': (u'אלג\'יריה', 'Algeria', u'Алжир'),
    'NG': (u'ניגריה', 'Nigeria', u'Нигерия'), 'ZA': (u'דרום אפריקה', 'South Africa', u'ЮАР'), 'KE': (u'קניה', 'Kenya', u'Кения'),
    'TH': (u'תאילנד', 'Thailand', u'Таиланд'), 'PH': (u'הפיליפינים', 'Philippines', u'Филиппины'), 'ID': (u'אינדונזיה', 'Indonesia', u'Индонезия'),
    'MY': (u'מלזיה', 'Malaysia', u'Малайзия'), 'SG': (u'סינגפור', 'Singapore', u'Сингапур'), 'VN': (u'וייטנאם', 'Vietnam', u'Вьетнам'),
    'PK': (u'פקיסטן', 'Pakistan', u'Пакистан'), 'BD': (u'בנגלדש', 'Bangladesh', u'Бангладеш'), 'LK': (u'סרי לנקה', 'Sri Lanka', u'Шри-Ланка'),
    'NP': (u'נפאל', 'Nepal', u'Непал'),
}

LANGS = {
    'en': (u'אנגלית', 'English', u'Английский'), 'he': (u'עברית', 'Hebrew', u'Иврит'), 'ru': (u'רוסית', 'Russian', u'Русский'),
    'fr': (u'צרפתית', 'French', u'Французский'), 'de': (u'גרמנית', 'German', u'Немецкий'), 'it': (u'איטלקית', 'Italian', u'Итальянский'),
    'es': (u'ספרדית', 'Spanish', u'Испанский'), 'pt': (u'פורטוגזית', 'Portuguese', u'Португальский'), 'ja': (u'יפנית', 'Japanese', u'Японский'),
    'ko': (u'קוריאנית', 'Korean', u'Корейский'), 'zh': (u'סינית', 'Chinese', u'Китайский'), 'cn': (u'קנטונזית', 'Cantonese', u'Кантонский'),
    'yue': (u'קנטונזית', 'Cantonese', u'Кантонский'), 'hi': (u'הינדי', 'Hindi', u'Хинди'), 'ta': (u'טמילית', 'Tamil', u'Тамильский'),
    'te': (u'טלוגו', 'Telugu', u'Телугу'), 'ml': (u'מליאלאם', 'Malayalam', u'Малаялам'), 'bn': (u'בנגלית', 'Bengali', u'Бенгальский'),
    'ar': (u'ערבית', 'Arabic', u'Арабский'), 'fa': (u'פרסית', 'Persian', u'Персидский'), 'tr': (u'טורקית', 'Turkish', u'Турецкий'),
    'pl': (u'פולנית', 'Polish', u'Польский'), 'cs': (u'צ\'כית', 'Czech', u'Чешский'), 'sk': (u'סלובקית', 'Slovak', u'Словацкий'),
    'hu': (u'הונגרית', 'Hungarian', u'Венгерский'), 'ro': (u'רומנית', 'Romanian', u'Румынский'), 'bg': (u'בולגרית', 'Bulgarian', u'Болгарский'),
    'sr': (u'סרבית', 'Serbian', u'Сербский'), 'hr': (u'קרואטית', 'Croatian', u'Хорватский'), 'sl': (u'סלובנית', 'Slovenian', u'Словенский'),
    'uk': (u'אוקראינית', 'Ukrainian', u'Украинский'), 'be': (u'בלארוסית', 'Belarusian', u'Белорусский'), 'ka': (u'גאורגית', 'Georgian', u'Грузинский'),
    'hy': (u'ארמנית', 'Armenian', u'Армянский'), 'az': (u'אזרית', 'Azerbaijani', u'Азербайджанский'), 'kk': (u'קזחית', 'Kazakh', u'Казахский'),
    'et': (u'אסטונית', 'Estonian', u'Эстонский'), 'lv': (u'לטבית', 'Latvian', u'Латышский'), 'lt': (u'ליטאית', 'Lithuanian', u'Литовский'),
    'sv': (u'שוודית', 'Swedish', u'Шведский'), 'no': (u'נורווגית', 'Norwegian', u'Норвежский'), 'nb': (u'נורווגית', 'Norwegian', u'Норвежский'),
    'da': (u'דנית', 'Danish', u'Датский'), 'fi': (u'פינית', 'Finnish', u'Финский'), 'is': (u'איסלנדית', 'Icelandic', u'Исландский'),
    'nl': (u'הולנדית', 'Dutch', u'Нидерландский'), 'el': (u'יוונית', 'Greek', u'Греческий'), 'yi': (u'יידיש', 'Yiddish', u'Идиш'),
    'th': (u'תאית', 'Thai', u'Тайский'), 'vi': (u'וייטנאמית', 'Vietnamese', u'Вьетнамский'), 'id': (u'אינדונזית', 'Indonesian', u'Индонезийский'),
    'ms': (u'מלאית', 'Malay', u'Малайский'), 'tl': (u'טגלוג', 'Tagalog', u'Тагальский'), 'ur': (u'אורדו', 'Urdu', u'Урду'),
    'la': (u'לטינית', 'Latin', u'Латинский'), 'ga': (u'אירית', 'Irish', u'Ирландский'), 'cy': (u'וולשית', 'Welsh', u'Валлийский'),
    'ca': (u'קטלאנית', 'Catalan', u'Каталанский'), 'eu': (u'בסקית', 'Basque', u'Баскский'), 'xx': (u'ללא דיבור', 'No language', u'Без речи'),
}

_TABLES = {'genre': GENRES, 'country': COUNTRIES, 'lang': LANGS}


def label(kind, code, lang='en'):
    """the name of a facet code in he / en / ru; decade / year and unknown codes come back as given"""
    tbl = _TABLES.get(kind)
    if not tbl:
        return u'%s' % code
    row = tbl.get(code) or tbl.get(str(code).upper()) or tbl.get(str(code).lower())
    if not row:
        return u'%s' % code
    return row[{'he': 0, 'en': 1, 'ru': 2}.get(lang, 1)]
