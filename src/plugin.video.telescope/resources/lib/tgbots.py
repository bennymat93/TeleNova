# -*- coding: utf-8 -*-
"""3.3.3: talking to Telegram bots that hand out files only when asked.

A search in Telegram finds what is already lying in the account's chats. A "request" bot has nothing lying there:
it answers a typed title with a list of buttons, a button with a file, or with a link to a second ("file store")
bot that sends the file after /start <code>. ask() does what a person does in that chat, in order:

  1. writes the title (after /start when the bot was never opened),
  2. reads every answer - also answers the bot EDITS in place (result pages),
  3. takes video files as they arrive,
  4. presses the buttons whose text fits the wanted title best (rank()), follows t.me/<bot>?start=<code> links and
     t.me/<channel>/<message> links, a few of each,
  5. notes "join this channel first" demands instead of guessing (joins them only when the user allowed it),
  6. stops when the bot went quiet, or at the time limit.

All coroutines here run on the Telegram loop of tgclient.TG. Nothing in this module knows about Kodi.
"""
import asyncio
import re
import threading
import time
import unicodedata

from .parser import VIDEO_EXT_RX as VIDEO_EXT     # 6.7.5: the engine's one list of video extensions

# bots that are tools of Telegram itself / of chat management - never asked for films
SYSTEM_BOTS = set('''botfather spambot stickers gif vid pic bing wiki imdb youtube bold telegram notoscam premiumbot
donate wallet like vote gamee replies channel_bot groupanonymousbot discussbot botsupport stars verifybot
quizbot pollbot gmailbot ifttt combot rose missrose_bot shieldy_bot grouphelpbot controllerbot
livegrambot manybot chatgpt cryptobot durov username_bot fragment tonkeeper jobs_bot'''.split())

_NAV = re.compile(u'^[\\W_]*(?:next|prev|previous|back|close|cancel|page|pages|more|menu|home|help|about|settings|'
                  u'language|share|donate|report|start|search|'
                  u'הבא|הקודם|חזרה|סגור|'
                  u'ביטול|עוד|תפריט|עזרה|'
                  u'שתף|דווח|'
                  u'далее|назад|закрыть|'
                  u'отмена|ещё|меню|'
                  u'помощь)[\\W_]*$', re.I | re.U)
_PAGE = re.compile(r'^[\W_]*\d+\s*(?:/|of)\s*\d+[\W_]*$', re.I | re.U)
_NEXT = re.compile(u'next|הבא|עוד|далее|ещё|'
                   u'➡|»|›|>>|⏩|▶', re.I | re.U)
_JOIN = re.compile(u'join|subscribe|הצטרף|להצטרף|'
                   u'הצטרפו|מנוי|'
                   u'подпис|вступ', re.I | re.U)
_RETRY = re.compile(u'try again|retry|joined|i.?ve joined|refresh|check|נסה שוב|'
                    u'הצטרפתי|בדוק|רענן|'
                    u'провер|подписался|'
                    u'ещё раз|✅|\U0001f504', re.I | re.U)
_URL = re.compile(r'(?:https?://|tg://)[^\s<>"\')\]]+|(?<![\w/@.])t\.me/[^\s<>"\')\]]+', re.I)


def ref(value):
    """A chat reference from a setting / URL parameter: numeric id -> int, anything else -> user name without '@'."""
    text = str(value).strip()
    if re.match(r'^-?\d+$', text):
        return int(text)
    text = re.sub(r'^(?:https?://)?(?:t\.me/|telegram\.me/)', '', text, flags=re.I)
    return text.lstrip('@').split('/')[0].split('?')[0]


def tme(url):
    """What a Telegram link asks for:
    ('start', bot, code) | ('msg', channel, message id) | ('join', link) | None for anything outside Telegram."""
    url = (url or '').strip()
    m = re.match(r'^tg://resolve\?(.+)$', url, re.I)
    if m:
        q = dict(x.split('=', 1) for x in m.group(1).split('&') if '=' in x)
        if q.get('domain') and q.get('start'):
            return ('start', q['domain'], q['start'])
        if q.get('domain') and (q.get('post') or '').isdigit():
            return ('msg', q['domain'], int(q['post']))
        return ('join', 'https://t.me/' + q['domain']) if q.get('domain') else None
    m = re.match(r'^(?:https?://)?(?:www\.)?(?:t|telegram)\.me/(.+)$', url, re.I)
    if not m:
        return None
    path, _, query = m.group(1).partition('?')
    parts = [x for x in path.split('/') if x]
    if not parts:
        return None
    args = dict(x.split('=', 1) for x in query.split('&') if '=' in x)
    if parts[0].startswith('+') or parts[0] == 'joinchat':
        return ('join', 'https://t.me/' + '/'.join(parts[:2]))
    if parts[0] == 'c' and len(parts) >= 3 and parts[1].isdigit() and parts[-1].isdigit():
        return ('msg', int('-100' + parts[1]), int(parts[-1]))
    if parts[0] in ('s', 'share', 'addstickers', 'proxy', 'socks', 'iv', 'addlist', 'boost', 'login', 'setlanguage'):
        return None
    if not re.match(r'^[A-Za-z][\w]{3,31}$', parts[0]):
        return None
    if args.get('start'):
        return ('start', parts[0], args['start'])
    if len(parts) >= 2 and parts[-1].isdigit():
        return ('msg', parts[0], int(parts[-1]))
    if len(parts) == 1 and not args:
        return ('join', 'https://t.me/' + parts[0])
    return None


def is_video(msg):
    f = getattr(msg, 'file', None)
    if f is None:
        return False
    mime = (f.mime_type or '').lower()
    return mime.startswith('video/') or bool(VIDEO_EXT.search(f.name or '')) or getattr(msg, 'video', None) is not None


def is_system_bot(username):
    return (username or '').lower() in SYSTEM_BOTS


# ------------------------------------------------------------------ safety (the web twin: tgsearch.js guarded / pressOk)
def _word(words):
    return re.compile(u'(?<![^\\W_])(?:' + words + u')(?![^\\W_])', re.I | re.U)


# a bot of these kinds is never written to by itself, even when it is archived
_GUARD = re.compile(u'wallet|bank|banco|banque|بنك|محفظة|银行|钱包|錢包|은행|지갑|אשראי|сбер|тинько|payment|paypal|pay(?:$|\\s)|crypto|bitcoin|usdt|binance|casino|exchange|login|signin|passw|verif|'
                    u'captcha|2fa|ארנק|בנק|תשלו|קריפטו|אימות|סיסמ|кошел|банк|оплат|плат[её]ж|крипт|авториз|парол|'
                    u'ticket|booking|clinic|doctor|insurance|delivery|courier|assistant|reminder|calendar|chatgpt|openai|camera|doorbell|invoice|כרטיס|קופת חולים|רופא|ביטוח|משלוח|חשמל|ארנונה|עיריי?ת|ממשל|מצלמ|תזכור|עוזר|билет|доставк|страхов|клиник|врач|ассистент|напомин|камер|госуслуг', re.I | re.U)
_GUARD_W = _word(u'gpt|ai|mail|email|notes?|todo|tax|taxi|alarm|health|medical|jobs?|shop|order|orders|crm|bill|bills|smart ?home|תור|תורים|שירות|דואר|מס|почта|такси|налог|магазин|'
                 u'pays|contact|feedback|admin|helpdesk|operator|credit|visa|loans?|otp|auth|authenticator|support|code|codes|bet|ton|trade|trading|p2p|gov|вход|כניסה|התחברות')


_SMALL = dict(zip(u'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢ', 'abcdefghijklmnoprstuvwyz'))
_CYR = dict(zip(u'аеорсухкмтнвіјѕ', 'aeopcyxkmthbijs'))
_HIDDEN = re.compile(u'(?![\u0306\u0308])[\u0300-\u036f\u0591-\u05c7\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufe0f\ufeff\u00ad]')


def fold(text):
    """fancy letters (bold, small capitals, a Cyrillic letter inside a Latin word, invisible signs) -> plain ones"""
    t = _HIDDEN.sub('', unicodedata.normalize('NFD', unicodedata.normalize('NFKC', text or '')))
    t = ''.join(_SMALL.get(c, c) for c in unicodedata.normalize('NFC', t).lower())

    def plain(m):
        z = m.group(0)
        return ''.join(_CYR.get(c, c) for c in z) if re.search('[a-z]', z) and re.search(u'[а-яіјѕ]', z) else z
    return re.sub(r'[^\W\d_]+', plain, t, flags=re.U)


# never written to by a search, whatever else the name says and even when switched on by hand
_HARD = re.compile(u'wallet|payment|paypal|pay(?:$|\\s)|crypto|bitcoin|usdt|binance|casino|login|signin|passw|2fa|ארנק|תשלו|קריפטו|סיסמ|кошел|оплат|плат[её]ж|крипт|парол', re.I | re.U)
_SOFT = _word(u'ai|gpt|codes?|notes?')           # harmless in the name of a film bot ("Movie AI", "film by code")
_REF = _word(u'auth|login|ref|referral|invite|connect|order')      # a start code that signs in or counts an invitation
_FILM = re.compile(u'\\bseries\\b|\\bdramas?\\b|дорам|мульт(?:ф|ик|сер)|фільм|серіал|צפייה ישירה|시리즈|電影|电视剧|映画|アニメ|ドラマ|سریال|movies?|films?|cinema|kino|tv ?shows?|tv ?series|web ?series|anime|netflix|\\bimdb\\b|кино|фильм|сериал|аниме|סרט(?!ן)|סדרה|סדרות|קולנוע|pel[ií]cula|\\bdizi(?:ler)?\\b|فيلم|فيلام|أفلام|افلام|مسلسل|电影|फिल्म|मूवी|드라마|영화', re.I | re.U)
_REL = re.compile(u'\\((?:19|20)\\d\\d\\)[\\s\\S]{0,200}\\((?:19|20)\\d\\d\\)|\\((?:19|20)\\d\\d\\)[^\\n]{0,40}\\d ?(?:gb|mb)|(?:עונה|season|сезон|시즌) ?\\d+[^\\n]{0,20}(?:פרק|episode|серия|화) ?\\d|\\d ?сезон[^\\n]{0,12}\\d ?сери|(?:1080|720|2160|480)p|\\.(?:mkv|mp4|avi)\\b|x26[45]|s\\d\\de\\d\\d|(?:file|video|media|קובץ|קבצים|файл|видео)[\\s\\S]{0,80}(?:deleted|יימחק|ימחק|удал)', re.I | re.U)
# (the text is fold()ed: no accents) codes, bookings, cameras, and bots that pass a message on to a person
_SERVICE = re.compile(u'\\byour (?:\\w+ )?(?:code|pin)(?: is|:)|is your (?:\\w+ )?code|your (?:bookings?|tickets?|reservation|balance is)|(?:book|buy|reserve) (?:your |a )?(?:tickets?|seats?)|motion detected|contact us using this bot|livegram|(?:admin|operator|manager|agent|we) will (?:reply|answer|get back)|codigo de (?:verific|segur|acceso)|code de (?:verif|secur|connexion)|bestätigungscode|رمز التحقق|验证码|驗證碼|인증 ?번호|認証コード|הקוד שלך|קוד האימות|הזמנת כרטיסים|הכרטיסים שלך|זוהתה תנועה|נציג (?:יחזור|ישיב|יענה)|ваш (?:код|билет)|купить билет|оператор (?:ответит|свяжется)|обнаружено движение|(?:verification|login|security|confirmation|one.?time) ?(?:code|password|pin)|\\botp\\b|your (?:appointment|invoice|account balance|order is)|קוד (?:אימות|כניסה|חד|אישור)|התור שלך|חשבונית|היתרה בחשבון|ההזמנה שלך|код (?:подтверж|для входа|авториз)|одноразов|ваш (?:заказ|счёт|счет|баланс)', re.I | re.U)


def _buttons(m):
    return [b for row in getattr(m, 'buttons', None) or [] for b in row]


def _text(m):
    return fold('\n'.join([getattr(m, 'message', None) or ''] + [getattr(b, 'text', None) or '' for b in _buttons(m)]))


def service_chat(msgs):
    """login codes, invoices, appointments, a camera, a person behind the bot, a button that asks for the phone number"""
    return any(not getattr(m, 'out', False) and (_SERVICE.search(_text(m)) or any(
        type(getattr(b, 'button', None)).__name__ in ('KeyboardButtonRequestPhone', 'KeyboardButtonRequestGeoLocation') for b in _buttons(m)))
        for m in msgs or [])


def _gave_link(msgs):
    """the bot answered a typed name with that name and a link to the file in Telegram (a file bot, a post of a channel)"""
    want = ''
    for m in sorted(msgs, key=lambda x: x.id):
        text = getattr(m, 'message', None) or ''
        if getattr(m, 'out', False):
            want = '' if text.startswith('/') or len(text.strip()) < 4 else fold(text).strip()
        elif want and want in _text(m):
            urls = _URL.findall(text) + [getattr(x, 'url', None) for x in _buttons(m) + list(getattr(m, 'entities', None) or [])]
            for what in (tme(u) for u in urls if isinstance(u, str)):
                if what and (what[0] == 'msg' or (what[0] == 'start' and not pays(what[2]) and not _REF.search(what[2].replace('_', ' ')))):
                    return True
    return False


def film_chat(ent, first, last):
    """Is this the chat of a film bot? Only such a bot is written to by itself: its name or its welcome speaks of films,
    or it sent film files; a chat with login codes, invoices or appointments never counts (a bank, a clinic, ...)"""
    def film(m):
        f = getattr(m, 'file', None)
        name = fold(getattr(f, 'name', None) or '')
        if name.endswith('.mkv') or _REL.search(re.sub(r'\.\w{2,4}$', '', name)) or re.search(r'[ ._-]e\d{2,3}[ ._-]', name):
            return True                          # (an episode may be small)
        big = f is not None and (getattr(f, 'size', None) or 0) >= 8e7
        return bool(_REL.search(_text(m)) or (big and ((getattr(f, 'mime_type', None) or '').startswith('video/')
                                                      or VIDEO_EXT.search(getattr(f, 'name', None) or ''))))
    early = [m for m in first or [] if not getattr(m, 'out', False)]
    got = early + [m for m in last or [] if not getattr(m, 'out', False)]
    if service_chat(got):
        return False
    name = ' '.join(getattr(ent, x, None) or '' for x in ('username', 'first_name', 'last_name')).replace('_', ' ')
    return bool(_FILM.search(fold(name))) or any(_FILM.search(_text(m)) for m in early) \
        or any(film(m) for m in got) or _gave_link(list(first or []) + list(last or []))


def guarded(ent):
    """a system, login, payment or official bot (ent: a Telegram user)"""
    g = lambda k: getattr(ent, k, None)  # noqa: E731
    if ent is None or is_system_bot(g('username')) or any(g(k) is True for k in ('verified', 'support', 'scam', 'fake', 'restricted')):
        return True
    return bool(_guard_name(ent))


def _guard_name(ent):
    """2 = a wallet, payment or login name, 1 = another name that is not written to by itself, 0 = fine"""
    g = lambda k: getattr(ent, k, None)  # noqa: E731
    name = u'%s %s %s' % (g('username') or '', g('first_name') or '', g('last_name') or '')
    name = re.sub(r'([a-z])([A-Z])', r'\1 \2', name).replace('_', ' ')
    name = re.sub(r'(?i)bot(?=$|\s)', ' ', name)
    both = (name, fold(name))
    if any(_HARD.search(x) for x in both):
        return 2
    film = _FILM.search(both[1])
    return int(any(_GUARD.search(x) or _GUARD_W.search(_SOFT.sub(' ', x) if film else x) for x in both))


def marked_ok(ent, last):
    """may a search write to a bot the viewer switched on by hand? His choice stands for a bot with a harmless chat;
    "Movie Bank" needs signs of films, a wallet / login name or a chat with codes never passes"""
    if is_system_bot(getattr(ent, 'username', None)) or any(getattr(ent, k, None) is True for k in ('support', 'scam', 'fake')) or service_chat(last):
        return False
    kind = _guard_name(ent)
    return kind == 0 or (kind == 1 and film_chat(ent, [], last))


# a button is pressed only when it names the wanted title or is a choice of a file / quality / season / episode; never
# one that pays, shares a contact, signs in or confirms something
_PAY_W = _word(u'ton|btc|eth|trx|usdt|withdraw|transfer|trial|rent|months?|tickets?|requests?|admins?|(?:order|book) now|place order|price|plans?|stars?|xtr|usd|eur|ils|nis|inr|rub|руб|цена|тариф|location|email|comprar|pagar|pago|acheter|payer|abonner|kaufen|bezahlen|pagamento|beli|bayar|satın al|öde|abone|'
               u'pay|paid|payments?|buy|purchase|checkout|invoice|premium|vip|upgrade|unlock|donate|donation|subscription|wallet|'
               u'deposit|top ?up|contacts?|phone|my number|share|log ?in|sign ?in|sign ?up|authori[sz]e|password|passport|codes?|'
               u'otp|קוד|код')
_PAY = re.compile(u'^[^\\w]*[\\d\\W]*[\u2b50\U0001f31f][\\d\\W]*$|בקשה|מנהל|заявк|админ|결제|구매|מחיר|מנוי|ש"ח|ש״ח|מיקום|שתפ|подпис|геолокац|اشتر|شراء|دفع|ادفع|خرید|پرداخت|भुगतान|खरीद|购买|支付|付款|購買|'
                  u'[$€₪₽£₹₴¥₺₩₸\U0001f4b3\U0001f4b0\U0001f48e\U0001f6d2]|תשלום|לשלם|שלמו|קנה|קנו|קנייה|לקנות|רכוש|רכיש|פרימיום|תרומ|תרמו|שתף|שתפו|'
                  u'שיתוף|לשתף|איש קשר|טלפון|התחבר|כניסה|סיסמ|оплат|купить|покупк|премиум|подписк|донат|контакт|телефон|'
                  u'подели|войти|парол|кошел|пополн', re.I | re.U)
_SURE_W = _word(u'join|joined|subscribe|follow|invite|refer|referral|register|unirse|rejoindre|beitreten|katıl|unir|'
                u'confirm|verify|agree|accept|allow|approve|yes|ok|okay|continue|proceed|delete|remove|stop|unsubscribe|reset|'
                u'כן|אישור|אשר|אשרו|לאשר|אימות|מסכים|מסכימה|המשך|מחק|מחיקה|да|ок|принять|принимаю|продолжить')
_SURE = re.compile(u'подтвер|соглас|разреш|удали|eliminar|borrar|confirm(?:ar|er|a$)|aceptar|supprimer|accepter|löschen|bestätig|حذف|تأكيد|删除|刪除|确认|確認|삭제|확인|вступ|присоедин|пригласи|הצטרפ|הצטרף|הירשמ|הרשמ|עקוב|עקבו|הזמינו|הזמן חבר|انضم|加入|订阅', re.I | re.U)
_PICK = re.compile(u'(?<!\\d)\\d{3,4}p(?![^\\W\\d_])|\\d\\s*(?:gb|mb|gib|mib|гб|мб|ג"ב|מ"ב|גיגה|מגה)|download|הורד|להוריד|скачать|'
                   u'קובץ|קבצים|файл|איכות|качеств|צפייה|לצפות|смотреть|(?:season|episode|עונה|פרק|сезон|серия)\\s*\\d|'
                   u'\\d\\s*(?:сезон|серия)|^[\\W_]*\\d{1,3}[\\W_]*$', re.I | re.U)
_PICK_W = _word(u'4k|uhd|fhd|hd|sd|hdr|cam|hevc|x26[45]|h26[45]|mkv|mp4|avi|files?|watch|get|get it|send|quality|s\\d{1,2}|e\\d{1,3}|'
                u's\\d{1,2} ?e\\d{1,3}|web ?dl|web ?rip|blu ?ray|שלח|שלחו')
_HERE = _word(u'here|click here|link|כאן|לחצו כאן|קישור|здесь|тут|ссылка')


_DANGER = _word(u'delete|remove|reset|unsubscribe|confirm|agree|accept|allow|approve|register|invite|מחק|מחיקה|אשר|אישור|מסכים')


def is_pick(label):
    label = fold(label)
    return bool(_PICK.search(label) or _PICK_W.search(label))


def _bare(label, query):
    """the label without the whole wanted title: "Pay It Forward 1080p" is no pay button"""
    t = re.sub(r'(?i)\s+(?:S\d+E\d+|\d{4})\s*$', '', fold(query)).strip()
    text = re.sub(r'[._]+', ' ', fold(label))
    rest = text.replace(t, ' ') if len(t.split()) > 1 else text
    if rest != text and len(t.split()) == 2 and (_PAY_W.search(t) or _SURE_W.search(t)) and not is_pick(rest) and not re.search(r'(?:19|20)\d\d', rest):
        return text                              # "Buy Now" alone is a button, "Buy Now 2024" the film
    return rest


def code_ok(code):
    """may this start code be sent by itself?"""
    return not pays(code) and not _REF.search(code.replace('_', ' '))


def pays(label, query=''):
    text = _bare(label, query)
    return bool(_PAY_W.search(text) or _PAY.search(text))


def press_ok(label, query=''):
    text = _bare(label, query)
    return not (pays(label, query) or _SURE_W.search(text) or _SURE.search(text))


def is_limit(error):
    """nothing was asked (a limit of Telegram, or the bot is not in the pool any more): not counted as an answer"""
    return str(error or '').startswith(('flood_wait_', 'PEER_FLOOD', 'guarded', 'not_in_pool', 'no_check'))


class Pace(object):
    """How fast bots are written to; kept over a restart (load() -> dict, save(dict)). PeerFlood = no bot is written to
    for a day, a flood wait = none before its end. The bots asked in the background also stay under HOUR / DAY."""
    HOUR, DAY = 60, 300

    def __init__(self, load=None, save=None):
        self._mem, self._top = {}, {'gate': 0, 'off': 0}         # _top: also when the file could not be written
        self._load, self._save = load or (lambda: self._mem), save or self._keep
        self._lock = threading.Lock()

    def _keep(self, d):
        self._mem = d

    def get(self):
        d, now = self._load() or {}, time.time()
        return {'log': [t for t in d.get('log') or [] if now - 86400 < t <= now], 'gate': max(d.get('gate') or 0, self._top['gate']),
                'off': max(d.get('off') or 0, self._top['off']),
                'via': d.get('via') or []}

    def blocked(self):
        d, now = self.get(), time.time()
        return 'PEER_FLOOD' if d['off'] > now else ('flood_wait_%d' % (d['gate'] - now + 1) if d['gate'] > now else '')

    def started(self, bot_id):
        return bot_id in self.get()['via']

    def sent(self, via=None):
        """via: a bot started through a link of another bot (kept, so that it may be started again)"""
        with self._lock:
            d = self.get()
            if via and via not in d['via']:
                d['via'] = (d['via'] + [via])[-300:]
            d['log'].append(int(time.time()))
            self._save(d)

    def error(self, exc):
        """an error of a write -> the error text of the answer ('' = not a limit)"""
        day = re.search(r'peer_?flood', '%s %s' % (type(exc).__name__, exc), re.I)
        sec = getattr(exc, 'seconds', None)
        if not day and not sec:
            return ''
        with self._lock:
            d = self.get()
            if day:
                d['off'] = int(time.time()) + 86400
            else:
                d['gate'] = max(d['gate'], time.time() + int(sec) + 0.3)
            self._top = {'gate': d['gate'], 'off': d['off']}
            self._save(d)
        return 'PEER_FLOOD' if day else 'flood_wait_%d' % int(sec)

    def wait(self):
        """seconds until one more bot may be asked in the background; None = not today"""
        d, now = self.get(), time.time()
        if d['off'] > now or len(d['log']) >= self.DAY:
            return None
        hour = [t for t in d['log'] if now - t < 3600]
        return max(0, d['gate'] - now, hour[-self.HOUR] + 3600 - now if len(hour) >= self.HOUR else 0)


def pace_of(tg):
    p = getattr(tg, 'bot_pace', None)
    if p is None:
        p = tg.bot_pace = Pace()
    return p


def _default_rank(query):
    words = set(w for w in re.findall(r'\w+', (query or '').lower(), re.U) if len(w) > 1)

    def rank(text):
        got = set(re.findall(r'\w+', (text or '').lower(), re.U))
        if not words:
            return 0.0
        return len(words & got) / float(len(words))
    return rank


class _Talk(object):
    """One request to one bot (and to the file-store bots it sends us to)."""

    def __init__(self, tg, query, rank, clicks, autojoin, res):
        self.tg = tg
        self.client = tg.client
        self.query = query
        self.rank = rank or _default_rank(query)
        self.left = int(clicks)
        self.autojoin = autojoin
        self.res = res
        self.watch = {}          # peer id -> [entity, newest message id already read]
        self.seen = {}           # (peer id, message id) -> signature (bots edit their answers)
        self.actions = []        # [priority, order, kind, payload, label]
        self.done = set()
        self.order = 0
        self.retry = None        # the "I joined - try again" button of a bot that demands a channel
        self.files = {}
        self.joined = self.pool = False
        self._joins, self._content = [], False

    # ---------------------------------------------------------------- reading
    @staticmethod
    def _sig(m):
        rows = getattr(m, 'buttons', None) or []
        return (getattr(m, 'edit_date', None), len(getattr(m, 'message', '') or ''),
                tuple(getattr(b, 'text', '') for row in rows for b in row))

    async def poll(self):
        fresh = 0
        for pid, slot in list(self.watch.items()):
            ent, floor = slot
            try:
                msgs = await self.client.get_messages(ent, min_id=floor, limit=40)
            except Exception as exc:
                self.tg.log('bot poll failed: %s' % exc)
                continue
            for m in sorted(msgs or [], key=lambda x: x.id):
                if getattr(m, 'out', False):
                    continue
                sig = self._sig(m)
                if self.seen.get((pid, m.id)) == sig:
                    continue
                self.seen[(pid, m.id)] = sig
                fresh += 1
                try:
                    self.handle(m)
                except Exception as exc:
                    self.tg.log('bot answer skipped: %r' % exc)
        return fresh

    def add_file(self, m):
        if not is_video(m):
            return False
        c = self.tg._to_cand(m)
        if not c:
            return False
        key = c.get('doc_id') or (c['chat_id'], c['msg_id'])
        if key not in self.files:
            c['via_bot'] = (self.res.get('bot') or {}).get('username') or (self.res.get('bot') or {}).get('title') or ''
            c['chat_kind'] = 'bot'
            self.files[key] = c
            self.res['files'].append(c)
        return True

    def add_drives(self, rows):
        """V10 DRIVES: an answer that is a drive link. The link is read, no button is pressed for it"""
        for c in rows:
            if c['doc_id'] in self.files or (c['drive']['kind'] != 'folder' and self.rank(c['file']) is None):
                continue
            c['via_bot'] = (self.res.get('bot') or {}).get('username') or (self.res.get('bot') or {}).get('title') or ''
            c['chat_kind'] = 'bot'
            self.files[c['doc_id']] = c
            self.res['files'].append(c)
            self._content = True

    def handle(self, m):
        self.res['answered'] = True
        text = getattr(m, 'message', '') or ''
        has_file = self.add_file(m)
        self._joins, self._content = [], False
        self.add_drives(self.tg._drv(m) if hasattr(self.tg, '_drv') else [])
        try:
            self._handle(m, text, has_file)
        finally:
            # "Join our channel" next to a download button is an advert; alone in an answer it is a demand
            if not has_file and not self._content:
                for link in self._joins:
                    if link not in self.res['join']:
                        self.res['join'].append(link)

    def _handle(self, m, text, has_file):
        base = self.rank(text[:300]) if text else 0.0
        callbacks = []
        for row in getattr(m, 'buttons', None) or []:
            for b in row:
                label = getattr(b, 'text', '') or ''
                link = getattr(b, 'url', None)
                data = getattr(b, 'data', None)
                raw = getattr(b, 'button', None)          # a button that signs in or wants the password is never used
                if getattr(raw, 'requires_password', None) is True or type(raw).__name__ in ('KeyboardButtonUrlAuth', 'KeyboardButtonWebView'):
                    continue
                if link:
                    self.link(link, label, text, has_file, base)
                elif data is not None:
                    callbacks.append((label, data))
        for label, data in callbacks:
            if _RETRY.search(label) and self.res['join'] and not pays(label, self.query) and not _SURE.search(fold(label)) and not _DANGER.search(fold(label)):
                self.retry = (m, data)
                continue
            if _PAGE.match(label):
                continue
            if _NAV.match(label):
                # the next page only under a list of titles / files
                if _NEXT.search(label) and press_ok(label, self.query) and any(not _NAV.match(x) and not _PAGE.match(x) and (is_pick(x) or (lambda v: v is None or v >= 0.5)(self.rank(x)))
                                               for x, _ in callbacks):
                    self.push(-0.5, 'click', (m, data), label)
                continue
            r = self.rank(label)
            if r is None:                        # the button names another episode / another film
                continue
            if not press_ok(label, self.query) or (r < 0.5 and not is_pick(label)):
                continue
            if r < 0.5 and base is not None and base >= 0.6 and len(callbacks) <= 4:
                r = 0.5                          # the title is in the text, the buttons only say "720p" / "Download"
            self.push(r if r >= 0.5 else r - 1.0, 'click', (m, data), label)
        if has_file:
            return
        try:
            pairs = m.get_entities_text() or []
        except Exception:
            pairs = []
        found = set()
        for ent, inner in pairs:
            link = getattr(ent, 'url', None) or (inner if type(ent).__name__ == 'MessageEntityUrl' else None)
            if link:
                found.add(link)
                self.link(link, inner if getattr(ent, 'url', None) else '', text, has_file, base)
        for link in _URL.findall(text):
            if link not in found:
                self.link(link, '', text, has_file, base)

    def link(self, url, label, text, has_file, base):
        what = tme(url)
        if not what:
            return
        r = self.rank(label) if label else base
        pick = what[0] == 'msg' or (bool(label) and (is_pick(label) or bool(_HERE.search(label))))
        if label and r is not None and r < 0.5 and base is not None and base >= 0.6 and pick:
            r = base
        if what[0] == 'join':
            # a bare channel link under a file is an advert; in an answer WITHOUT a file that talks about joining
            # it is the bot's "subscribe first" demand
            if not has_file and (_JOIN.search(label or '') or _JOIN.search(text or '')):
                self._joins.append(what[1])
            return
        if r is None or (what[0] == 'start' and (pays(what[2]) or _REF.search(what[2].replace('_', ' ')) or (label and not press_ok(label, self.query)) or (r < 0.5 and not pick))):
            return
        self.push(r if r >= 0.5 else r - 1.0, what[0], what[1:], label or url)

    def push(self, prio, kind, payload, label):
        key = (kind, payload[1] if kind == 'click' else payload)
        if key in self.done:
            return
        for a in self.actions:
            if (a[2], a[3][1] if a[2] == 'click' else a[3]) == key:
                return
        self.order += 1
        if prio >= 0.5:
            self._content = True
        self.actions.append([prio, self.order, kind, payload, label])

    # ---------------------------------------------------------------- acting
    def next_action(self, allow_weak):
        if not self.actions or self.left <= 0:
            return None
        self.actions.sort(key=lambda a: (-a[0], a[1]))
        best = self.actions[0]
        if best[0] < 0.5 and not allow_weak:
            return None
        self.actions.pop(0)
        return best

    async def act(self, action):
        prio, _, kind, payload, label = action
        self.done.add((kind, payload[1] if kind == 'click' else payload))
        self.left -= 1
        self.res['clicked'] += 1
        try:
            if kind == 'click':
                m, data = payload
                ans = await asyncio.wait_for(m.click(data=data), 8)
                link = getattr(ans, 'url', None)
                note = getattr(ans, 'message', None)
                if note:
                    self.res['notes'].append(note[:200])
                    if _JOIN.search(note):
                        self.res['needs_join'] = True
                if link:
                    self.link(link, label, '', False, max(prio, 0.5))
                    if getattr(self.tg, 'drives', None) is not None:
                        self.add_drives(self.tg.drives.rows(getattr(m, 'message', '') or '', (), [{'text': label, 'url': link}],
                                                            {'chat_title': (self.res.get('bot') or {}).get('title') or ''}))
            elif kind == 'start':
                await self.start(payload[0], payload[1])
            elif kind == 'msg':
                m = await self.client.get_messages(payload[0], ids=payload[1])
                if m is not None:
                    self.add_file(m)
        except asyncio.TimeoutError:
            pass
        except Exception as exc:
            limit = '' if kind == 'msg' else pace_of(self.tg).error(exc)
            if limit:
                self.left, self.res['limit'] = 0, limit
            self.tg.log('bot action %s failed: %r' % (kind, exc))

    def tg_off(self, ent):
        off = getattr(self.tg, 'bot_off', None)
        return bool(off and off(getattr(ent, 'username', None), ent.id))

    async def start(self, bot, code):
        from telethon.tl.functions.messages import StartBotRequest
        ent = await self.client.get_entity(ref(bot))
        if not getattr(ent, 'bot', False) or guarded(ent) or self.tg_off(ent):
            return
        pace = pace_of(self.tg)
        if ent.id != (self.res.get('bot') or {}).get('id'):
            # another bot that sends the file: not one the viewer uses for something else
            last = await self.client.get_messages(ent, limit=50)
            if service_chat(last) or (last and not pace.started(ent.id) and not film_chat(ent, [], last)):
                return
        await self.tg.hush(ent)
        if ent.id not in self.watch:
            last = await self.client.get_messages(ent, limit=1)
            self.watch[ent.id] = [ent, last[0].id if last else 0]
        if pace.blocked() or (self.pool and pace.wait() != 0):
            self.left = 0
            return
        pace.sent(ent.id)
        await self.client(StartBotRequest(bot=ent, peer=ent, start_param=code))
        self.last_start = (bot, code)

    async def join_all(self):
        ok = 0
        for link in self.res['join'][:3]:
            try:
                await self.tg.join(link, quiet=True)      # 4.1.2: a channel a bot demanded: muted and archived
                ok += 1
            except Exception as exc:
                self.tg.log('bot join %s failed: %r' % (link, exc))
        self.joined = True
        self.res['joined'] = ok
        return ok


async def ask(tg, bot, query, timeout=14.0, clicks=5, rank=None, autojoin=False, pool=False, auto=False):
    """Ask one bot for `query`. -> {'files': [candidates], 'join': [links the bot demands], 'notes': [...],
    'answered': bool, 'clicked': n, 'bot': {...}, 'took': seconds}. Never raises for a bot that misbehaves.
    auto: a search asks, not the viewer himself - a sensitive chat is not written to, also when the bot is switched on.
    pool: an archived bot asked by itself - it stays archived, and a request another device sent lately is not repeated."""
    t0 = time.time()
    res = {'files': [], 'join': [], 'notes': [], 'answered': False, 'clicked': 0, 'bot': None, 'took': 0.0,
           'error': None}
    client = tg.client
    try:
        ent = await client.get_entity(ref(bot))
    except Exception as exc:
        res['error'] = 'bot_not_found: %s' % type(exc).__name__
        return res
    if not getattr(ent, 'bot', False):
        res['error'] = 'not_a_bot'
        return res
    if is_system_bot(getattr(ent, 'username', None)) or (pool and guarded(ent)):
        res['error'] = 'guarded'
        return res
    pace = pace_of(tg)
    res['bot'] = {'id': ent.id, 'username': getattr(ent, 'username', None),
                  'title': getattr(ent, 'first_name', '') or getattr(ent, 'username', '') or ''}
    deadline = t0 + float(timeout)
    async with tg.bot_lock(ent.id):
        talk = _Talk(tg, query, rank, clicks, autojoin, res)
        talk.pool = pool
        res['error'] = pace.blocked() or None
        if res['error']:
            return res
        try:
            last = await client.get_messages(ent, limit=100 if pool or auto else 1)
            if service_chat(last) if pool else (auto and not marked_ok(ent, last)):
                res['error'] = 'guarded'          # (it may have turned sensitive since it was checked)
                return res
            await tg.hush(ent)                    # 4.1.2: the bot's answers must not ring on the viewer's phone
            twin = None
            if pool:                              # the viewer's other device asked the same thing in the last half hour:
                for m in last or []:              # its answers are read, nothing is written
                    when = getattr(m, 'date', None)
                    if getattr(m, 'out', False) and m.message == query and when and time.time() - when.timestamp() < 1800:
                        twin = m
                        break
            if twin is not None:
                talk.watch[ent.id] = [ent, twin.id]
                res['reused'] = True
                await talk.poll()
                if res['files']:
                    talk.left = 0
            elif not last:                        # never opened: a bot answers nobody before /start
                pace.sent()
                first = await client.send_message(ent, '/start')
                talk.watch[ent.id] = [ent, first.id]
                until = time.time() + 3.0
                while time.time() < until and not await talk.poll():
                    await asyncio.sleep(0.4)
                talk.actions = []                 # the welcome menu is not an answer to the request
                talk.res['answered'] = False
            if twin is None:
                if pool and pace.wait() != 0:     # the last message of this hour went to another bot meanwhile
                    res['error'] = 'no_check'
                    return res
                pace.sent()
                sent = await client.send_message(ent, query)
                talk.watch[ent.id] = [ent, sent.id]
        except Exception as exc:                  # FloodWaitError, PeerFloodError, YouBlockedUserError, UserIsBlockedError ...
            res['error'] = pace.error(exc) or type(exc).__name__
            return res
        mark = time.time()                        # the last moment something happened
        while time.time() < deadline:
            await asyncio.sleep(0.5)
            if await talk.poll():
                mark = time.time()
            now = time.time()
            idle = now - mark
            if res['join'] and autojoin and not talk.joined:
                if await talk.join_all():
                    if talk.retry:
                        talk.push(1.0, 'click', talk.retry, 'retry')
                    elif getattr(talk, 'last_start', None):
                        talk.done.discard(('start', talk.last_start))
                        talk.push(1.0, 'start', talk.last_start, 'retry')
                    elif not pace.blocked():
                        try:
                            pace.sent()
                            again = await client.send_message(ent, query)
                            talk.watch[ent.id][1] = again.id
                        except Exception as exc:
                            pace.error(exc)
                    mark = time.time()
                continue
            action = talk.next_action(allow_weak=not res['files'] and res['answered'] and idle >= 1.0)
            if action is not None:
                await talk.act(action)
                mark = time.time()
                continue
            if not res['answered']:
                if idle >= 7.0:                   # a dead bot
                    res['error'] = 'no_answer'
                    break
            elif idle >= (2.0 if res['files'] else 4.5):
                break
        await tg.seen(ent)                        # 4.1.2: read by the engine = read (no unread counter)
        if pool and res['answered']:
            # an answer takes a chat that is not muted out of the archive: back to where the viewer put it
            try:
                if not await tg.in_archive(ent):
                    await client.edit_folder(ent, 1)
            except Exception as exc:
                tg.log('bot: archive: %s' % type(exc).__name__)
    res['took'] = round(time.time() - t0, 2)
    return res


async def ask_many(tg, bot, queries, timeout=14.0, clicks=5, rank=None, autojoin=False, pool=False, auto=False):
    """The first wording that brings files wins; a second wording is tried only with time to spare."""
    t0 = time.time()
    res = None
    for q in queries[:2]:
        left = timeout - (time.time() - t0)
        if left < 5 or (res is not None and pool and pace_of(tg).wait() != 0):
            break
        one = await ask(tg, bot, q, left, clicks, rank, autojoin, pool, auto)
        if res is None:
            res = one
        else:
            one['join'] = list(dict.fromkeys(res['join'] + one['join']))
            one['notes'] = res['notes'] + one['notes']
            one['clicked'] += res['clicked']
            one['answered'] = one['answered'] or res['answered']
            res = one
        if res['files'] or res['error'] in ('bot_not_found', 'not_a_bot') or res['join'] or res.get('limit') or is_limit(res['error']) \
                or (pool and res['error']):
            break
    if res is not None:
        res['took'] = round(time.time() - t0, 2)
    return res or {'files': [], 'join': [], 'notes': [], 'answered': False, 'clicked': 0, 'bot': None,
                   'took': 0.0, 'error': 'no_time'}


async def inline(tg, bot, query, limit=20, timeout=6.0):
    """Inline bots answer '@bot title' with ready files. They are registered as virtual messages, so the stream
    proxy plays them like any other file - nothing is sent to any chat."""
    out = []
    try:
        ent = await tg.client.get_entity(ref(bot))
        if not getattr(ent, 'bot', False) or not getattr(ent, 'bot_inline_placeholder', None):
            return out
        results = await asyncio.wait_for(tg.client.inline_query(ent, query), timeout)
    except Exception as exc:
        tg.log('inline %s failed: %r' % (bot, exc))
        return out
    for r in list(results or [])[:limit]:
        doc = getattr(r, 'document', None)
        if doc is None or not hasattr(doc, 'mime_type'):
            continue
        text = ' '.join(x for x in [getattr(r, 'title', '') or '', getattr(r, 'description', '') or ''] if x)
        m = tg.virtual(ent, doc, text)
        if m is not None and is_video(m):
            c = tg._to_cand(m)
            if c:
                c['via_bot'] = getattr(ent, 'username', '') or ''
                c['chat_kind'] = 'bot'
                out.append(c)
    return out


async def with_videos(tg, ids, limit=None, state=None):
    """Which of these bot chats already hold a video? (= bots that have sent the user films before). Every bot is looked
    at (it was the first 30 only); a flood wait ends the scan, state['cut'] then says that it is not complete."""
    from telethon.tl import types
    good = []
    for cid in list(ids)[:limit or None]:
        try:
            msgs = await tg.client.get_messages(cid, limit=1, filter=types.InputMessagesFilterVideo())
            if not msgs:
                docs = await tg.client.get_messages(cid, limit=5, filter=types.InputMessagesFilterDocument())
                msgs = [m for m in docs or [] if is_video(m)]
            if msgs:
                good.append(cid)
        except Exception as exc:
            tg.log('bot scan %s failed: %r' % (cid, exc))
            if getattr(exc, 'seconds', None):
                if state is not None:
                    state['cut'] = True
                break
        await asyncio.sleep(0.15)
    return good
