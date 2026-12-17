# -*- coding: utf-8 -*-
"""Telethon (MTProto) wrapper living inside the Kodi service.

A dedicated asyncio loop runs in a background thread; the HTTP proxy / RPC threads submit
coroutines with run()/submit().  Everything Telegram-specific is kept here so that the rest
of the add-on can be tested with a fake client.
"""
import asyncio
import collections
import zlib
import os
import json
import re
import threading
import time

from .parser import VIDEO_EXT_RX       # 6.7.5: the engine's one list of video extensions

PART = 512 * 1024    # Telethon's MAX_CHUNK_SIZE per upload.getFile request
CHUNK = 1024 * 1024  # upload.getFile: limit divisible by 4K, 1MB % limit == 0, no 1MB boundary crossing


def _video_attr(doc):
    """11.0.2: a document sent with a video attribute but another mime (application/octet-stream ...) is a video"""
    return any(type(a).__name__ == 'DocumentAttributeVideo' for a in (getattr(doc, 'attributes', None) or []))


class TGError(Exception):
    pass


class _Virtual(object):
    """Looks like a message to _to_cand() / read_chunk(): a document handed out by an inline bot."""
    virtual = True

    def __init__(self, vid, chat, document, file, text):
        self.id = vid
        self.chat = chat
        self.chat_id = chat.id
        self.media = document
        self.file = file
        self.message = text
        self.date = getattr(document, 'date', None)
        self.video = document if (getattr(document, 'mime_type', '') or '').startswith('video/') else None


class TG(object):
    def __init__(self, api_id, api_hash, session_path, log, parallel=4):
        self.api_id = int(api_id)
        self.api_hash = api_hash
        self.session_path = session_path
        self.log = log
        self.parallel = max(1, int(parallel))
        self.loop = None
        self.client = None
        self.thread = None
        self._ready = threading.Event()
        self._login = {}
        self._qr = None
        self._docs = collections.OrderedDict()   # (chat_id, msg_id) -> message
        self._dl_sem = None
        self._search_sem = None
        self.me = None
        self._virtual = collections.OrderedDict()   # 3.3.3: files of inline bots (no message exists for them)
        self._virtual_seq = 0
        self._bot_locks = {}
        self.leads_on, self.leads = False, collections.OrderedDict()      # V10 FORMS: messages that may lead to a file
        self._joins, self._join_parts = None, collections.OrderedDict()

    # ------------------------------------------------------------------ lifecycle
    def start(self, timeout=60):
        self.thread = threading.Thread(target=self._run_loop, name='telescope-tg', daemon=True)
        self.thread.start()
        if not self._ready.wait(30):
            raise TGError('Telegram loop did not start')
        self.run(self._connect(), timeout)

    def _run_loop(self):
        self.loop = asyncio.new_event_loop()
        asyncio.set_event_loop(self.loop)
        self._dl_sem = asyncio.Semaphore(self.parallel * 2)
        self._search_sem = asyncio.Semaphore(5)
        self._ready.set()
        self.loop.run_forever()

    async def _connect(self):
        from telethon import TelegramClient
        # 3.3: connection_retries=None = retry forever (Telethon 1.x). With 5 retries the client gave up after a
        # longer outage and stayed disconnected until Kodi was restarted
        self.client = TelegramClient(self.session_path, self.api_id, self.api_hash,
                                     device_model='Kodi', system_version='TeleScope', app_version='1.0',
                                     connection_retries=None, retry_delay=2, auto_reconnect=True,
                                     request_retries=2, flood_sleep_threshold=0)   # 3.3.1: every flood wait reaches our own gate (_flood)
        await self.client.connect()
        if await self.client.is_user_authorized():
            self.me = await self.client.get_me()
        if not getattr(self, '_lag_task', None):
            self._lag_task = asyncio.ensure_future(self._lag_watch())
        return True

    async def reconnect(self):
        """3.3: called by the service's watchdog when the client is found disconnected."""
        if not self.client.is_connected():
            try:
                await self.client.connect()
            except Exception as exc:
                # 4.2: a client whose session was closed (an older logout, a deleted session file) cannot connect
                # again - a fresh one can
                self.log('reconnect failed (%s): a fresh Telegram client' % type(exc).__name__)
                try:        # 11.10.0: the old client was never closed, so its sockets and tasks stayed alive beside the new one
                    await self.client.disconnect()
                except Exception:
                    pass
                await self._connect()
                return True
        if self.me is None and await self.client.is_user_authorized():
            self.me = await self.client.get_me()
        if not getattr(self, '_lag_task', None):     # 6.5.1: a start that was cut after connect() never made it
            self._lag_task = asyncio.ensure_future(self._lag_watch())
        return True

    def stop(self, timeout=10):
        if self.loop and self.client:
            try:
                self.run(self.client.disconnect(), timeout)
            except Exception:
                pass
        if self.loop:
            self.loop.call_soon_threadsafe(self.loop.stop)

    def run(self, coro, timeout=60):
        if not self.loop:
            raise TGError('not started')
        fut = asyncio.run_coroutine_threadsafe(coro, self.loop)
        try:
            return fut.result(timeout)
        except Exception:
            fut.cancel()
            raise

    def submit(self, coro):
        return asyncio.run_coroutine_threadsafe(coro, self.loop)

    # ------------------------------------------------------------------ auth
    async def status(self):
        ok = bool(self.client and self.client.is_connected())
        auth = bool(ok and await self.client.is_user_authorized())
        if auth and not self.me:
            self.me = await self.client.get_me()
        me = None
        if auth and self.me:
            me = {'name': ' '.join(x for x in [self.me.first_name, self.me.last_name] if x),
                  'username': self.me.username, 'premium': bool(getattr(self.me, 'premium', False))}
        return {'connected': ok, 'authorized': auth, 'me': me}

    # ------------------------------------------------------------------ 4.0.4: the setup kept in the account
    # One small file per device in the account's own "Saved Messages": every device logged in to the same account
    # sees it. Nothing is sent to any chat but the account's own.
    CLOUD_TAG = '#TeleNovaSetup'

    async def cloud_list(self, limit=30):
        out = []
        async for m in self.client.iter_messages('me', search=self.CLOUD_TAG, limit=limit):
            if not m.file or not (m.message or '').startswith(self.CLOUD_TAG):
                continue
            note = {}
            try:
                note = json.loads((m.message or '')[len(self.CLOUD_TAG):].strip() or '{}')
            except ValueError:
                pass
            out.append({'id': m.id, 'date': int(m.date.timestamp()) if m.date else 0, 'size': m.file.size or 0,
                        'name': m.file.name or '', 'note': note if isinstance(note, dict) else {}})
        out.sort(key=lambda x: -x['date'])
        return out

    async def cloud_put(self, name, data, note):
        """uploads the file, then removes the older files of the same device (note['device'])"""
        import io
        buf = io.BytesIO(data)
        buf.name = name
        caption = '%s %s' % (self.CLOUD_TAG, json.dumps(note, ensure_ascii=False, sort_keys=True))
        msg = await self.client.send_file('me', buf, caption=caption[:1000], force_document=True, silent=True)
        old = [x['id'] for x in await self.cloud_list() if x['id'] != msg.id
               and (x['note'].get('device') == note.get('device'))]
        if old:
            await self.client.delete_messages('me', old)
        return {'id': msg.id, 'date': int(msg.date.timestamp()) if msg.date else int(time.time()), 'removed': len(old)}

    async def cloud_get(self, msg_id, limit=64 * 1024 * 1024):
        m = await self.client.get_messages('me', ids=int(msg_id))
        if not m or not m.file or not (m.message or '').startswith(self.CLOUD_TAG):
            raise TGError('no such setup file')
        if (m.file.size or 0) > limit:
            raise TGError('setup file too large')
        return await self.client.download_media(m, bytes)

    async def send_saved(self, text):
        """sends a plain text message to the account's own Saved Messages ('me') only. The text is never logged."""
        text = str(text or '').strip()
        if not text:
            raise TGError('empty message')
        msg = await self.client.send_message('me', text[:4000], link_preview=False, silent=True)
        return {'ok': True, 'id': getattr(msg, 'id', 0)}

    async def cloud_delete(self, ids):
        own = set(x['id'] for x in await self.cloud_list(100))
        ids = [int(i) for i in ids if int(i) in own]         # only setup files, never another message
        if ids:
            await self.client.delete_messages('me', ids)
        return len(ids)

    # 4.0.6: the login by phone, see tgauth.py. Every step answers with a dict - {'error': reason, ...} instead of
    # an exception - so the screen can let the viewer type again without asking Telegram for another code.
    def _auth(self):
        from . import tgauth
        if getattr(self, '_login_state', None) is None:
            self._login_state = tgauth.LoginState()
        return self._login_state

    async def _password_hint(self):
        try:
            from telethon import functions
            pw = await self.client(functions.account.GetPasswordRequest())
            return getattr(pw, 'hint', '') or ''
        except Exception:
            return ''

    async def send_code(self, phone, again=False):
        from . import tgauth
        st = self._auth()
        number = tgauth.normalize_phone(phone)
        if not number:
            return {'sent': False, 'error': 'phone_invalid'}
        if st.reusable(number) and not again:
            return dict(st.info, sent=True, reused=True, phone=number)
        if st.flood_left():
            return {'sent': False, 'error': 'flood', 'wait': st.flood_left()}
        try:
            sent = await self.client.send_code_request(number)
        except Exception as exc:
            info = tgauth.error_info(exc)
            if info['error'] == 'flood':
                st.flood(info.get('wait'))
            self.log('login: code request refused: %s' % info['detail'])
            return dict(info, sent=False)
        st.remember(number, sent.phone_code_hash, tgauth.sent_info(sent))
        self._login = {'phone': number, 'hash': sent.phone_code_hash}
        return dict(st.info, sent=True, phone=number)

    async def resend_code(self):
        """the next way Telegram offers for the same login (usually SMS after the in-app code)"""
        from . import tgauth
        st = self._auth()
        if not st.hash:
            return {'sent': False, 'error': 'code_expired'}
        if not st.can_resend():
            return {'sent': False, 'error': 'too_early' if st.info.get('next') else 'no_more_ways',
                    'wait': max(0, int((st.info.get('timeout') or 0) - (time.time() - st.sent_at)))}
        try:
            from telethon import functions
            sent = await self.client(functions.auth.ResendCodeRequest(st.phone, st.hash))
        except Exception as exc:
            info = tgauth.error_info(exc)
            if info['error'] == 'flood':
                st.flood(info.get('wait'))
            self.log('login: resend refused: %s' % info['detail'])
            return dict(info, sent=False)
        st.remember(st.phone, sent.phone_code_hash, tgauth.sent_info(sent))
        self._login = {'phone': st.phone, 'hash': sent.phone_code_hash}
        return dict(st.info, sent=True, phone=st.phone)

    async def sign_in(self, code):
        from . import tgauth
        st = self._auth()
        code = re.sub(r'\D', '', code or '')
        if not st.hash:
            return {'ok': False, 'error': 'code_expired'}
        if not code:
            return {'ok': False, 'error': 'code_invalid'}
        try:
            self.me = await self.client.sign_in(st.phone, code, phone_code_hash=st.hash)
        except Exception as exc:
            info = tgauth.error_info(exc)
            if info['error'] == 'password_needed':
                return {'ok': False, 'password': True, 'hint': await self._password_hint()}
            if info['error'] == 'code_expired':
                st.forget()
            if info['error'] == 'flood':
                st.flood(info.get('wait'))
            self.log('login: code refused: %s' % info['detail'])
            return dict(info, ok=False)
        st.forget()
        return {'ok': True}

    async def sign_in_password(self, password):
        from . import tgauth
        try:
            self.me = await self.client.sign_in(password=password)
        except Exception as exc:
            info = tgauth.error_info(exc)
            self.log('login: password refused: %s' % info['detail'])
            if info['error'] == 'password_invalid':
                info['hint'] = await self._password_hint()
            return dict(info, ok=False)
        self._auth().forget()
        return {'ok': True}

    def _qr_clear(self):
        """6.5.1: the QR login is over (done, cancelled, failed for good): its token and its update handler go"""
        self._qr = None
        handler, self._qr_handler = getattr(self, '_qr_handler', None), None
        self._qr_event = None
        if handler is not None and self.client is not None:
            try:
                self.client.remove_event_handler(handler)
            except Exception:
                pass

    async def qr_start(self):
        """-> {'url', 'expires'} | {'ok': False, 'error': reason} (6.5.1: never an exception - no client yet, no
        network and a refusal by Telegram each end the login with a reason the viewer can read)"""
        from . import tgauth
        if not self.client or not self.client.is_connected():
            return {'ok': False, 'error': 'network', 'detail': 'not connected'}
        self._qr_clear()
        try:
            from telethon import events
            from telethon.tl import types
            self._qr = await self.client.qr_login()
            # ONE handler for the whole login. Telethon's own wait() adds and removes its handler on every call;
            # this engine waits in short slices, so an approval that arrived between two of them was noticed only
            # when the token expired (up to ~30 s later).
            event = asyncio.Event()

            async def on_token(_update):
                event.set()
            self.client.add_event_handler(on_token, events.Raw(types.UpdateLoginToken))
            self._qr_event, self._qr_handler = event, on_token
        except Exception as exc:
            self._qr_clear()
            self.log('login: QR start refused: %s' % type(exc).__name__)
            return dict(tgauth.error_info(exc), ok=False)
        return {'url': self._qr.url, 'expires': self._qr.expires.timestamp() if self._qr.expires else 0}

    async def qr_cancel(self):
        """6.5.1: the login window was closed - nothing of the login stays behind in the engine"""
        self._qr_clear()
        return {'ok': True}

    async def qr_accept(self, token):
        """4.2 (device pairing): this logged-in session approves another device's login token
        (auth.acceptLoginToken). token: the base64url text of its tg://login?token=... -> {'ok', 'error'}"""
        import base64
        from telethon.tl.functions.auth import AcceptLoginTokenRequest
        text = str(token or '').strip()
        if text.startswith('tg://'):
            text = text.split('token=', 1)[-1]
        try:
            raw = base64.urlsafe_b64decode(text + '=' * (-len(text) % 4))
        except (ValueError, TypeError):
            return {'ok': False, 'error': 'bad_token'}
        if not raw or len(raw) > 512:
            return {'ok': False, 'error': 'bad_token'}
        try:
            await self.client(AcceptLoginTokenRequest(token=raw))
            return {'ok': True}
        except Exception as exc:                       # AuthTokenExpiredError, AuthTokenInvalidError, ...
            return {'ok': False, 'error': type(exc).__name__}

    async def _qr_settle(self):
        """4.2 (live pairing test 17/11): the state of the QR login read from Telegram itself.
        Telethon's wait() must run without a break while the token is accepted; this engine waits in short slices,
        so the "token accepted" update can fall between two of them and the login hung - and once the token had
        been accepted, the next export came back as LoginTokenMigrateTo (the account lives in another data
        centre), which has no expiry: AttributeError. This asks again and finishes the way Telethon does:
        LoginTokenMigrateTo -> switch data centre + importLoginToken; LoginTokenSuccess -> logged in.
        -> {'ok': True} | {'ok': False} | {'ok': False, 'url'} | {'ok': False, 'password': True, ...}
           | {'ok': False, 'error': reason, 'detail'} (6.5.1: every other failure - it used to be raised raw)"""
        from . import tgauth
        from telethon.errors import SessionPasswordNeededError
        from telethon.tl import functions, types
        try:
            resp = await self.client(self._qr._request)
            if isinstance(resp, types.auth.LoginTokenMigrateTo):
                await self.client._switch_dc(resp.dc_id)
                resp = await self.client(functions.auth.ImportLoginTokenRequest(resp.token))
            if isinstance(resp, types.auth.LoginTokenSuccess):
                user = resp.authorization.user
                await self.client._on_login(user)
                self.me = user
                self._qr_clear()
                return {'ok': True}
            if isinstance(resp, types.auth.LoginToken):
                self._qr._resp = resp                  # not accepted yet: a fresh token (the URL changes)
                return {'ok': False, 'url': self._qr.url}
            self._qr_clear()
            return {'ok': False, 'error': 'other', 'detail': type(resp).__name__}
        except SessionPasswordNeededError:
            self._qr_clear()
            return {'ok': False, 'password': True, 'hint': await self._password_hint()}
        except Exception as exc:
            if 'AuthTokenExpired' in type(exc).__name__:
                try:                                   # the token ran out: a new one, the same login goes on
                    self._qr._resp = await self.client(self._qr._request)
                    if isinstance(self._qr._resp, types.auth.LoginToken):
                        return {'ok': False, 'url': self._qr.url}
                    exc = RuntimeError(type(self._qr._resp).__name__)
                except Exception as again:
                    exc = again
            info = tgauth.error_info(exc)
            self.log('login: QR not finished: %s' % info['detail'])
            if info['error'] != 'network':             # no network: the login itself still stands, asked again later
                self._qr_clear()
            return dict(info, ok=False)

    async def qr_check(self):
        """4.2 (device pairing): the configured device has accepted this device's token - finish the login now"""
        if not self._qr:
            return {'ok': bool(self.me)}
        return await self._qr_settle()

    async def qr_wait(self, timeout=5):
        """waits up to `timeout` s for Telegram's "token accepted" update (one handler for the whole login, see
        qr_start), then asks Telegram where the login stands. Answers like _qr_settle()."""
        if not self._qr:
            return {'ok': bool(self.me)}
        try:
            timeout = min(25.0, max(0.0, float(timeout)))
        except (TypeError, ValueError):
            timeout = 4.0
        event = getattr(self, '_qr_event', None)
        got = False
        try:
            if event is None:
                await asyncio.sleep(timeout)
            else:
                await asyncio.wait_for(event.wait(), timeout)
                got = True
        except asyncio.TimeoutError:
            pass
        if not self._qr:                               # cancelled meanwhile (the window was closed)
            return {'ok': bool(self.me)}
        if got:
            event.clear()
            return await self._qr_settle()
        expires = getattr(self._qr._resp, 'expires', None)          # 4.2: a migrate / success answer has none
        if expires is None or expires.timestamp() < time.time() + 2:
            # expired (or already answered): Telegram tells where the login stands - accepted meanwhile, or a
            # fresh token for the QR code
            return await self._qr_settle()
        return {'ok': False}

    async def logout(self):
        """4.2 (found in the live pairing test, 17/11): Telethon's log_out() deletes the session and closes it, and
        connect() on that same client can never succeed again - the engine reported "telegram is disconnected -
        reconnecting" every 30 s and no new login was possible until Kodi was restarted. A fresh client is made."""
        try:
            await self.client.log_out()
        finally:
            self.me = None
            self._qr_clear()
            try:
                await self.client.disconnect()
            except Exception:
                pass
            await self._connect()
        return True

    # ------------------------------------------------------------------ helpers
    def _remember(self, msg):
        key = (msg.chat_id, msg.id)
        self._docs[key] = msg
        self._docs.move_to_end(key)
        while len(self._docs) > 500:           # 3.3: whole Message objects - 3000 of them is a lot on a 1 GB box
            self._docs.popitem(last=False)

    def _to_cand(self, msg, keep=True):
        f = msg.file
        if f is None:
            return None
        chat = msg.chat
        title = ''
        if chat is not None:
            title = getattr(chat, 'title', None) or ' '.join(
                x for x in [getattr(chat, 'first_name', ''), getattr(chat, 'last_name', '')] if x)
        mime = f.mime_type or ''
        name = f.name or ''
        if not name and mime.startswith('video/'):
            name = 'video_%d.%s' % (msg.id, (f.ext or '.mp4').lstrip('.'))
        doc = getattr(msg.media, 'document', None)
        if doc is None and hasattr(msg.media, 'mime_type') and hasattr(msg.media, 'access_hash'):
            doc = msg.media                    # 3.3.3: a virtual message carries the document itself
        if keep and not getattr(msg, 'virtual', False):
            self._remember(msg)
        if chat is None:
            kind = ''
        elif getattr(chat, 'bot', False):
            kind = 'bot'
        elif getattr(chat, 'broadcast', False):
            kind = 'channel'
        elif hasattr(chat, 'title'):
            kind = 'group'
        else:
            kind = 'user'
        return {
            'chat_kind': kind,
            'chat_id': msg.chat_id, 'msg_id': msg.id, 'file': name, 'size': f.size or 0, 'mime': mime,
            'duration': int(f.duration or 0) if getattr(f, 'duration', None) else 0,
            'width': getattr(f, 'width', 0) or 0, 'height': getattr(f, 'height', 0) or 0,
            'caption': msg.message or '', 'chat_title': title,
            'chat_username': getattr(chat, 'username', None) if chat is not None else None,
            'date': int(msg.date.timestamp()) if msg.date else 0,
            'doc_id': getattr(doc, 'id', None), 'is_video_attr': msg.video is not None or _video_attr(doc),
        }

    def _drv(self, msg):
        """V10 DRIVES: the links to cloud drives a message holds, as rows (drivenet.py); never raises"""
        d = getattr(self, 'drives', None)
        try:
            return d.of_message(msg) if d is not None else []
        except Exception as exc:
            self.log('drive links: %s' % type(exc).__name__)
            return []

    # ------------------------------------------------------------------ search / browse
    def _links(self, msg):
        """11.0.2: magnets, direct video addresses and YouTube / Dailymotion / archive.org pages in a message's text and
        in its hidden (entity) addresses -> rows (tglinks.py); never raises"""
        try:
            from . import tglinks
            text = msg.message or ''
            urls = [getattr(e, 'url', None) for e in (getattr(msg, 'entities', None) or [])]
            if not urls and 'http' not in text and 'magnet:' not in text:
                return []
            chat = getattr(msg, 'chat', None)
            title = getattr(chat, 'title', None) or '' if chat is not None else ''
            return tglinks.links(text, urls, msg.chat_id, msg.id, title, int(msg.date.timestamp()) if msg.date else 0)
        except Exception as exc:
            self.log('message links: %s' % type(exc).__name__)
            return []

    def _rows_of(self, msg):
        rows = self._drv(msg) + self._links(msg)
        if msg.file is not None:
            c = self._to_cand(msg)
            if c:
                rows.append(c)
        return rows

    async def search(self, query, limit=100, chats=None, kinds=None, budget=None, saved=True):
        """One unfiltered request per query (the way Telemedia searches): Telegram answers faster and is far
        less likely to rate-limit than with two filtered searches per query. Non-media hits are dropped here.
        11.0.2 (parity with the web build): the account's Saved Messages are searched too; a short flood wait is
        waited out and asked again, a longer one (or the end of the 45 s budget) skips the chat with its reason
        (budget.skipped: no_access / not_found / flood_N / time_budget / error); links in the text are rows."""
        from . import tglinks
        out = []
        if budget is None:
            budget = tglinks.Budget()
        self.last_budget = budget

        async def one(entity, lim, where):
            async with self._search_sem:
                for attempt in (0, 1):
                    if budget.over():
                        budget.skip(where, 'time_budget')
                        return
                    try:
                        if entity is None:
                            # 4.3: the first page of the search over all chats is asked for by hand, so that the
                            # place it stopped at is known and search_more() can go on from there
                            msgs = await asyncio.wait_for(self._global_first(query, lim), max(1.0, budget.left()))
                            for msg in msgs:
                                self.lead(msg)
                                out.extend(self._rows_of(msg))
                                ch = getattr(msg, 'chat', None)
                                if getattr(ch, 'forum', False) and ch not in forums:
                                    forums.append(ch)
                            return
                        got = []

                        async def read():
                            async for msg in self.client.iter_messages(entity, search=query, limit=lim):
                                self.lead(msg)
                                got.extend(self._rows_of(msg))
                        try:
                            await asyncio.wait_for(read(), max(1.0, budget.left()))
                        finally:
                            out.extend(got)      # what came before the end of the budget is kept
                        return
                    except asyncio.TimeoutError:
                        budget.skip(where, 'time_budget')
                        return
                    except Exception as exc:
                        why = tglinks.skip_reason(exc)
                        sec = int(getattr(exc, 'seconds', 0) or 0)
                        if why.startswith('flood_') and attempt == 0 and sec <= tglinks.SHORT_FLOOD and sec < budget.left():
                            await asyncio.sleep(sec + 0.5)
                            continue
                        budget.skip(where, why)
                        self.log('search %r in %s skipped: %s' % (query, where, why))
                        return

        forums = []
        jobs = [one(None, limit, 'all')]
        if saved:
            jobs.append(one('me', max(20, limit // 3), 'saved'))
        # 3.3.3: `chats` may hold ids of joined chats (bot chats included) and @names of public channels the
        # account never joined - Telegram searches inside a public channel without a membership
        for chat in chats or []:
            jobs.append(one(self.ref(chat), max(20, limit // 3), chat))
        await asyncio.gather(*jobs)
        if forums and not budget.over():
            await self._forum_search(query, forums, budget, max(20, limit // 3), out)
        return tglinks.dedup_forwards(out)

    async def _forum_topics(self, ent):
        """the newest topics of a forum supergroup (channels.GetForumTopicsRequest; newer Telethon: messages.)"""
        from telethon.tl import functions
        from . import tglinks
        req = getattr(functions.channels, 'GetForumTopicsRequest', None)
        if req is not None:
            return await self.client(req(channel=ent, offset_date=None, offset_id=0, offset_topic=0,
                                         limit=tglinks.FORUM_TOPICS))
        return await self.client(functions.messages.GetForumTopicsRequest(
            peer=ent, offset_date=None, offset_id=0, offset_topic=0, limit=tglinks.FORUM_TOPICS))

    async def _forum_search(self, query, forums, budget, lim, out):
        """11.1.x (parity with web/tgsearch.js 11.0.2): a forum supergroup where the global search found something is
        searched topic by topic too (the global search answers few messages per chat). Shared by all the queries of
        one search through budget.forums: at most FORUM_CHATS forums, FORUM_TOPICS topics each (listed once),
        FORUM_Q queries per forum, all inside the same time budget; what fails is a skipped reason, never an error."""
        from . import tglinks
        state, picked = budget.forums, []
        for ent in forums:
            fid = getattr(ent, 'id', None)
            if fid is None:
                continue
            st = state.get(fid)
            if st is None:
                if len(state) >= tglinks.FORUM_CHATS:
                    continue
                st = state[fid] = {'ent': ent, 'topics': None, 'q': 0, 'lock': asyncio.Lock()}
            if st['q'] >= tglinks.FORUM_Q:
                continue
            st['q'] += 1
            picked.append(st)

        async def one_forum(st):
            ent = st['ent']
            name = getattr(ent, 'username', None) or ent.id
            async with st['lock']:
                if st['topics'] is None:
                    st['topics'] = []
                    if budget.over():
                        budget.skip('forum:%s' % name, 'time_budget')
                        return
                    try:
                        r = await asyncio.wait_for(self._forum_topics(ent), max(1.0, budget.left()))
                    except asyncio.TimeoutError:
                        budget.skip('forum:%s' % name, 'time_budget')
                        return
                    except Exception as exc:
                        budget.skip('forum:%s' % name, tglinks.skip_reason(exc))
                        return
                    st['topics'] = [tp.id for tp in (getattr(r, 'topics', None) or [])
                                    if tp is not None and getattr(tp, 'id', None)
                                    and type(tp).__name__ != 'ForumTopicDeleted'][:tglinks.FORUM_TOPICS]

            async def topic(tid):
                where = 'topic:%s/%s' % (name, tid)
                if budget.over():
                    budget.skip(where, 'time_budget')
                    return
                got = []

                async def read():
                    async with self._search_sem:
                        async for msg in self.client.iter_messages(ent, search=query, limit=lim, reply_to=tid):
                            self.lead(msg)
                            got.extend(self._rows_of(msg))
                try:
                    await asyncio.wait_for(read(), max(1.0, budget.left()))
                except asyncio.TimeoutError:
                    budget.skip(where, 'time_budget')
                except Exception as exc:
                    budget.skip(where, tglinks.skip_reason(exc))
                finally:
                    out.extend(got)
            await asyncio.gather(*[topic(tid) for tid in st['topics']])
        if picked:
            await asyncio.gather(*[one_forum(st) for st in picked])

    # ------------------------------------------------------------------ 4.3: the search over all chats, page by page
    # messages.searchGlobal answers with the newest hits and, when there are more, with a "next_rate". Asking again
    # with that rate, the chat and the id of the last message gives the next (older) page. search() remembers where
    # the first page of every query stopped; search_more() goes on from there - a few pages at most, inside a time
    # budget, never against a flood wait, and without the messages an earlier page already gave.
    SEARCH_PAGE = 100            # Telegram's maximum for one page
    SEARCH_GAP = 0.25            # s between two pages of one query
    SEARCH_KEEP = 600            # s a remembered place stays usable
    SEARCH_QUERIES = 48          # remembered queries

    def _pages(self):
        st = getattr(self, '_search_pages', None)
        if st is None:
            st = self._search_pages = collections.OrderedDict()
        return st

    def _page_state(self, query, fresh=False):
        st = self._pages()
        row = st.get(query)
        if fresh or row is None or time.time() - row['at'] > self.SEARCH_KEEP:
            row = st[query] = {'at': time.time(), 'cur': (0, None, 0), 'more': False, 'seen': set(), 'pages': 0}
        st.move_to_end(query)
        while len(st) > self.SEARCH_QUERIES:
            st.popitem(last=False)
        return row

    def search_has_more(self, query):
        """True when the last page read for `query` said that older hits exist (and nothing forbids asking)."""
        row = self._pages().get(query)
        if not row or time.time() - row['at'] > self.SEARCH_KEEP:
            return False
        return bool(row['more']) and time.time() >= getattr(self, '_search_gate', 0.0)

    async def _global_page(self, query, cur, limit):
        """One messages.searchGlobal request. cur = (rate, chat of the last message, id of the last message).
        -> (messages, the place to go on from or None when Telegram has nothing older)"""
        from telethon import utils
        from telethon.tl import functions, types
        rate, peer, last_id = cur
        r = await self.client(functions.messages.SearchGlobalRequest(
            q=query or '', filter=types.InputMessagesFilterEmpty(), min_date=None, max_date=None,
            offset_rate=int(rate or 0), offset_peer=peer or types.InputPeerEmpty(), offset_id=int(last_id or 0),
            limit=int(limit)))
        ents = {}
        for x in list(getattr(r, 'users', None) or []) + list(getattr(r, 'chats', None) or []):
            try:
                ents[utils.get_peer_id(x)] = x
            except Exception:
                pass
        out = []
        for m in getattr(r, 'messages', None) or []:
            if isinstance(m, types.MessageEmpty):
                continue
            finish = getattr(m, '_finish_init', None)      # what Telethon's own iterator does with a raw answer
            if finish is not None:
                finish(self.client, ents, None)
            out.append(m)
        nxt = None
        next_rate = getattr(r, 'next_rate', None)
        if out and next_rate:                              # no next_rate = this was the last page
            last = out[-1]
            nxt = (next_rate, getattr(last, 'input_chat', None), last.id)
        return out, nxt

    def _page_take(self, row, msgs, nxt):
        """Books one page into the state of its query -> the messages no earlier page gave."""
        new = []
        for m in msgs:
            key = (getattr(m, 'chat_id', None), m.id)
            if key in row['seen']:
                continue
            row['seen'].add(key)
            new.append(m)
        row['pages'] += 1
        row['at'] = time.time()
        if nxt is None or nxt == row['cur'] or not new:
            row['more'] = False                            # the end, or Telegram repeats itself: never asked again
        else:
            row['cur'], row['more'] = nxt, True
        return new

    async def _global_first(self, query, limit):
        """The newest hits of `query` over all chats (what iter_messages(None, search=...) gives), remembered as
        page one. Anything unexpected in the hand-made request falls back to Telethon's iterator."""
        from telethon import errors
        row = self._page_state(query, fresh=True)
        try:
            msgs, nxt = await self._global_page(query, row['cur'], min(int(limit), self.SEARCH_PAGE))
        except errors.FloodWaitError as exc:
            self._search_gate = time.time() + int(getattr(exc, 'seconds', 5) or 5) + 0.5
            raise
        except (asyncio.CancelledError, ConnectionError, asyncio.TimeoutError):
            raise
        except Exception as exc:
            self.log('search %r: paged request not usable (%s) - plain search' % (query, type(exc).__name__))
            self._pages().pop(query, None)
            return [m async for m in self.client.iter_messages(None, search=query, limit=limit)]
        return self._page_take(row, msgs, nxt)

    async def search_more(self, query, pages=2, budget=4.0, limit=None):
        """Older hits of `query` over all chats: up to `pages` more pages after the ones already read, within
        `budget` seconds. Stops at the end of the results, when a page brings nothing new, when the time is up and
        when Telegram asks to wait (the wait is remembered - no paging at all until it is over).
        -> {'items': [candidates with a file], 'pages': read now, 'messages': new messages seen, 'more': bool,
            'stopped': 'end' | 'pages' | 'time' | 'flood' | 'error'}"""
        from telethon import errors
        t_end = time.time() + float(budget)
        limit = min(int(limit or self.SEARCH_PAGE), self.SEARCH_PAGE)
        row = self._page_state(query)
        res = {'items': [], 'pages': 0, 'messages': 0, 'more': False, 'stopped': 'pages'}
        first = row['pages'] == 0
        for n in range(max(0, int(pages))):
            if not first and not row['more']:
                res['stopped'] = 'end'
                break
            if time.time() < getattr(self, '_search_gate', 0.0):
                res['stopped'] = 'flood'
                break
            left = t_end - time.time()
            if left <= 0.3:
                res['stopped'] = 'time'
                break
            try:
                async with self._search_sem:
                    # Telethon sleeps through a short flood wait by itself: the time limit ends that as well
                    msgs, nxt = await asyncio.wait_for(self._global_page(query, row['cur'], limit), left)
            except errors.FloodWaitError as exc:
                self._search_gate = time.time() + int(getattr(exc, 'seconds', 5) or 5) + 0.5
                getattr(self, 'info', self.log)('search: Telegram asked to wait %ss - no more pages until then' % getattr(exc, 'seconds', '?'))
                res['stopped'] = 'flood'
                break
            except asyncio.TimeoutError:
                res['stopped'] = 'time'
                break
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.log('search %r page failed: %s' % (query, type(exc).__name__))
                res['stopped'] = 'error'
                break
            first = False
            new = self._page_take(row, msgs, nxt)
            res['pages'] += 1
            res['messages'] += len(new)
            for msg in new:
                res['items'].extend(self._drv(msg))
                if msg.file is None:
                    continue
                c = self._to_cand(msg)
                if c:
                    res['items'].append(c)     # a forward of a file already seen is kept: the caller uses it as a mirror
            if not row['more']:
                res['stopped'] = 'end'
                break
            if n + 1 < int(pages):
                await asyncio.sleep(min(self.SEARCH_GAP, max(0.0, t_end - time.time())))
        res['more'] = bool(row['more'])
        return res

    async def search_in(self, chat, query, limit=100, quiet=False):
        """3.3.5: the files of ONE chat that match the text. Inside a chat Telegram's search is complete; the search
        over all chats returns the newest hits only."""
        out = []
        if quiet:
            # the background sweep over every source (tgcover.py): it never takes a place from a search the viewer
            # waits for (a flood wait would hold it), and does not push the playing film out of the message memory.
            # -> (files, how many messages the page held)
            n = 0
            async for msg in self.client.iter_messages(self.ref(chat), search=query, limit=limit):
                n += 1
                self.lead(msg)
                out.extend(self._drv(msg))
                c = self._to_cand(msg, keep=False) if msg.file is not None else None
                if c:
                    out.append(c)
            return out, n
        async with self._search_sem:
            async for msg in self.client.iter_messages(self.ref(chat), search=query, limit=limit):
                out.extend(self._drv(msg))
                if msg.file is None:
                    continue
                c = self._to_cand(msg)
                if c:
                    out.append(c)
        return out

    async def dialogs(self, limit=300, bots=True):
        """Channels, groups and - 3.3.3 - bots. A bot chat is where "request" bots leave their files; it used to be
        filtered out, so those files could be searched but never browsed and the bot could not be chosen."""
        from .tgbots import guarded
        res = []
        # 4.1.2: archived=None asks for the main list AND the archive (the viewer keeps most sources archived so
        # that they do not ring); limit=None = every chat, however many
        async for d in self.client.iter_dialogs(limit=limit or None, archived=None):
            ent = d.entity
            is_bot = bool(d.is_user and getattr(ent, 'bot', False))
            if not (d.is_channel or d.is_group or (bots and is_bot)):
                continue
            if is_bot and getattr(ent, 'deleted', False):
                continue
            kind = 'bot' if is_bot else ('channel' if (d.is_channel and not d.is_group) else 'group')
            res.append({'id': d.id, 'title': d.name, 'username': getattr(ent, 'username', None),
                        'channel': kind == 'channel', 'kind': kind, 'unread': d.unread_count,
                        'inline': bool(getattr(ent, 'bot_inline_placeholder', None)) if is_bot else False,
                        'members': getattr(ent, 'participants_count', None),
                        'archived': bool(getattr(d, 'archived', False) or getattr(d, 'folder_id', 0) == 1)})
            if is_bot:                           # V10 POOL: may it be written to by itself, is its chat used (tgbots.py)
                last = getattr(d, 'message', None)
                res[-1].update(guard=guarded(ent), top=getattr(last, 'id', 0) or 0, out=bool(getattr(last, 'out', False)))
        return res

    async def in_archive(self, chat):
        """V10 POOL: is this one chat in the archive now (one small request, asked right before a bot is written to)"""
        from telethon.tl import functions, types
        peer = await self.client.get_input_entity(chat)
        r = await self.client(functions.messages.GetPeerDialogsRequest(peers=[types.InputDialogPeer(peer)]))
        return bool(r.dialogs) and getattr(r.dialogs[0], 'folder_id', None) == 1

    async def bot_used(self, chat):
        """V10 POOL: 0 = the bot's chat holds no outgoing message (a login bot that only writes to the account),
        1 = used, and the chat of a film bot (tgbots.film_chat), 2 = used, but not seen to be a film bot"""
        from .tgbots import film_chat
        first = await self.client.get_messages(chat, limit=5, reverse=True) or []
        last = await self.client.get_messages(chat, limit=100) or []
        if not any(getattr(m, 'out', False) for m in list(first) + list(last)):
            return 0
        return 1 if film_chat(await self.client.get_entity(chat), first, last) else 2

    # ------------------------------------------------------------------ 4.1.2: the engine never makes the phone ring
    # Searching is silent by nature. Talking to a bot is not: its answers are new messages, and every search that asked
    # a bot made the viewer's phone ring (and pulled an archived bot chat back into the main list). So a chat the
    # engine writes to is muted once (for ever - the viewer can unmute it in Telegram), its answers are marked as
    # read as soon as the engine has read them, and a channel the engine joined because a bot demanded it is muted
    # and put into the archive. Nothing here limits what is searched or which files can be used.
    MUTE_FOREVER = 2 ** 31 - 1

    def quiet_mode(self):
        return bool(getattr(self, 'quiet', True))

    async def hush(self, entity, archive=False):
        """mute `entity` for good (once per run and chat); archive=True also moves it to the archive.
        -> True when Telegram accepted it; never raises"""
        if not self.quiet_mode():
            return False
        done = getattr(self, '_hushed', None)
        if done is None:
            done = self._hushed = set()
        try:
            from telethon.tl import functions, types
            peer = await self.client.get_input_entity(entity)
            key = (getattr(peer, 'user_id', None) or getattr(peer, 'channel_id', None) or getattr(peer, 'chat_id', None), archive)
            if key in done:
                return True
            await self.client(functions.account.UpdateNotifySettingsRequest(
                peer=types.InputNotifyPeer(peer),
                settings=types.InputPeerNotifySettings(mute_until=self.MUTE_FOREVER, show_previews=False, silent=True)))
            if archive:
                await self.client.edit_folder(peer, 1)
            done.add(key)
            return True
        except Exception as exc:
            self.log('quiet: could not mute a chat: %s' % type(exc).__name__)
            return False

    async def seen(self, entity):
        """what the engine has read is marked as read: no unread counter is left behind. Never raises"""
        if not self.quiet_mode():
            return False
        try:
            await self.client.send_read_acknowledge(entity, clear_mentions=True)
            return True
        except Exception as exc:
            self.log('quiet: could not mark a chat as read: %s' % type(exc).__name__)
            return False

    async def chat_videos(self, chat_id, offset_id=0, limit=50, query=None):
        from telethon.tl import types
        out, last = [], 0
        chat_id = self.ref(chat_id)                # 3.3.3: also the @name of a public channel that was not joined
        async for msg in self.client.iter_messages(chat_id, limit=limit, offset_id=offset_id, search=query or None,
                                                   filter=types.InputMessagesFilterVideo()):
            c = self._to_cand(msg)
            last = msg.id
            if c:
                out.append(c)
        if len(out) < limit // 2:  # many channels post mkv as plain documents
            async for msg in self.client.iter_messages(chat_id, limit=limit, offset_id=offset_id,
                                                       search=query or None,
                                                       filter=types.InputMessagesFilterDocument()):
                c = self._to_cand(msg)
                if c and (c['mime'].startswith('video/') or VIDEO_EXT_RX.search(c['file'] or '')):
                    if not any(x['msg_id'] == c['msg_id'] for x in out):
                        out.append(c)
                last = min(last or msg.id, msg.id)
        nxt = last if len(out) >= limit // 2 else 0
        if getattr(self, 'drives', None) is not None:
            # V10 DRIVES: messages that hold drive links instead of files, for the stretch this page covers. The
            # address filter finds written and hidden links; links in buttons come from the newest plain messages
            links, seen = [], set()
            for flt, most in ((types.InputMessagesFilterUrl(), limit * 4 if nxt else limit), (None, 100)):
                n = low = 0
                async for msg in self.client.iter_messages(chat_id, limit=most, offset_id=offset_id, search=query or None,
                                                           min_id=max(0, nxt - 1), filter=flt):
                    n, low = n + 1, msg.id
                    for c in self._drv(msg):
                        if c['doc_id'] not in seen:
                            seen.add(c['doc_id'])
                            links.append(c)
                if flt is not None and n >= most:          # more links than fit: the page ends where they end
                    out, nxt = [c for c in out if c['msg_id'] >= low], low
            out += [c for c in links if (c.get('from_msg') or 0) >= nxt]
        out.sort(key=lambda c: c.get('from_msg') or c['msg_id'], reverse=True)
        return {'items': out, 'next': nxt}

    async def join(self, link, quiet=None):
        """quiet: mute the joined chat and put it into the archive (default: the engine's quiet mode)"""
        from telethon.tl.functions.channels import JoinChannelRequest
        from telethon.tl.functions.messages import ImportChatInviteRequest
        link = link.strip()
        m = re.search(r'(?:joinchat/|/\+|^\+)([\w-]+)', link)
        if m:
            res = await self.client(ImportChatInviteRequest(m.group(1)))
        else:
            name = re.sub(r'^(?:https?://)?(?:t\.me/|telegram\.me/)?@?', '', link).split('/')[0]
            res = await self.client(JoinChannelRequest(name))
        self.joined_at = time.time()             # the kept chat list is too old now (tgcover.py)
        if quiet if quiet is not None else self.quiet_mode():
            for chat in getattr(res, 'chats', None) or []:
                await self.hush(chat, archive=True)
        return True

    async def leave(self, chat_id):
        await self.client.delete_dialog(chat_id)
        return True

    @staticmethod
    def ref(value):
        from .tgbots import ref
        return ref(value)

    @staticmethod
    def _found_row(ent, mine, hits):
        """One search hit (channel / group / bot) as a plain row, or None for what must never be offered."""
        from telethon import utils
        if getattr(ent, 'scam', False) or getattr(ent, 'fake', False) or getattr(ent, 'deleted', False):
            return None
        if getattr(ent, 'restricted', False) and getattr(ent, 'restriction_reason', None):
            return None
        is_bot = bool(getattr(ent, 'bot', False))
        if not is_bot and not hasattr(ent, 'title'):
            return None                                            # a person
        try:
            pid = utils.get_peer_id(ent)
        except Exception:
            pid = getattr(ent, 'id', 0)
        if is_bot:
            title = ' '.join(x for x in [getattr(ent, 'first_name', ''), getattr(ent, 'last_name', '')] if x)
            kind, joined = 'bot', pid in mine
            members = getattr(ent, 'bot_active_users', None)
        else:
            title = getattr(ent, 'title', '') or ''
            kind = 'channel' if getattr(ent, 'broadcast', False) else 'group'
            joined = (pid in mine) or (hasattr(ent, 'left') and not getattr(ent, 'left', True))
            members = getattr(ent, 'participants_count', None)
        return {'id': pid, 'title': title, 'username': getattr(ent, 'username', None), 'kind': kind,
                'channel': kind == 'channel', 'members': members, 'joined': bool(joined),
                'verified': bool(getattr(ent, 'verified', False)), 'hits': hits,
                'inline': bool(getattr(ent, 'bot_inline_placeholder', None)) if is_bot else False}

    async def discover(self, query, limit=40):
        """Public channels, groups and bots for a text. 3.3.3: several wordings at once (a list of queries), bots
        are returned too (they were dropped), scam / fake / restricted chats never are, every row says whether the
        account is already in it, and the rows come ranked: found by more wordings first, then by audience."""
        from telethon import utils
        from telethon.tl.functions.contacts import SearchRequest
        queries = [query] if not isinstance(query, (list, tuple)) else list(query)
        queries = [q for q in queries if q and len(q.strip()) >= 2][:5]

        async def one(q):
            async with self._search_sem:
                try:
                    return await self.client(SearchRequest(q=q, limit=limit))
                except Exception as exc:
                    self.log('discover %r failed: %s' % (q, exc))
                    return None
        rows = {}
        for res in await asyncio.gather(*[one(q) for q in queries]):
            if res is None:
                continue
            mine = set()
            for peer in getattr(res, 'my_results', None) or []:
                try:
                    mine.add(utils.get_peer_id(peer))
                except Exception:
                    pass
            for ent in list(getattr(res, 'chats', None) or []) + list(getattr(res, 'users', None) or []):
                row = self._found_row(ent, mine, 1)
                if row is None:
                    continue
                if row['id'] in rows:
                    rows[row['id']]['hits'] += 1
                    rows[row['id']]['joined'] = rows[row['id']]['joined'] or row['joined']
                else:
                    rows[row['id']] = row
        out = list(rows.values())
        out.sort(key=lambda r: (r['joined'], -r['hits'], -(r['members'] or 0), not r['username']))
        return out

    async def similar(self, chats, limit=60):
        """3.3.3: channels Telegram itself recommends next to the given ones ("similar channels"). Channels that
        several of the user's channels point to come first."""
        from telethon.tl.functions.channels import GetChannelRecommendationsRequest
        rows = {}
        for chat in list(chats)[:8]:
            try:
                res = await self.client(GetChannelRecommendationsRequest(
                    channel=await self.client.get_input_entity(self.ref(chat))))
            except Exception as exc:
                self.log('similar %s failed: %s' % (chat, exc))
                continue
            for ent in getattr(res, 'chats', None) or []:
                row = self._found_row(ent, (), 1)
                if row is None or row['joined']:
                    continue
                if row['id'] in rows:
                    rows[row['id']]['hits'] += 1
                else:
                    rows[row['id']] = row
            await asyncio.sleep(0.2)
        out = sorted(rows.values(), key=lambda r: (-r['hits'], -(r['members'] or 0)))
        return out[:limit]

    # ------------------------------------------------------------------ bots (3.3.3)
    def bot_lock(self, bot_id):
        """One conversation at a time with one bot - two requests in the same chat would read each other's answers."""
        lock = self._bot_locks.get(bot_id)
        if lock is None:
            lock = self._bot_locks[bot_id] = asyncio.Lock()
        return lock

    def virtual(self, chat, document, text=''):
        """A file that exists without a message (the answer of an inline bot)."""
        try:
            from telethon.tl.custom.file import File
            self._virtual_seq += 1
            m = _Virtual(1900000000 + self._virtual_seq, chat, document, File(document), text)
        except Exception as exc:
            self.log('virtual file failed: %r' % exc)
            return None
        self._virtual[(m.chat_id, m.id)] = m
        while len(self._virtual) > 300:
            self._virtual.popitem(last=False)
        return m

    async def bot_ask(self, bot, queries, timeout=14.0, clicks=5, rank=None, autojoin=False, inline=True, pool=False, auto=False):
        from . import tgbots
        if not isinstance(queries, (list, tuple)):
            queries = [queries]
        jobs = [tgbots.ask_many(self, bot, list(queries), timeout, clicks, rank, autojoin, pool, auto)]
        if inline:
            jobs.append(tgbots.inline(self, bot, queries[0], timeout=min(6.0, timeout)))
        got = await asyncio.gather(*jobs)
        res = got[0]
        if len(got) > 1 and got[1]:
            known = set(c.get('doc_id') for c in res['files'])
            res['files'] += [c for c in got[1] if c.get('doc_id') not in known]
            res['inline'] = len(got[1])
        return res

    async def bots_with_videos(self, ids):
        from . import tgbots
        return await tgbots.with_videos(self, ids)

    # ------------------------------------------------------------------ files
    # V10 FORMS (tgforms.py, setting tg_forms): leads, and films read out of archive volumes / slices. A joined file has
    # the chat id tgforms.JOIN_CHAT and a number; its recipe is kept beside the session, so "continue" finds it later
    def lead(self, msg):
        if not self.leads_on:
            return
        try:
            from . import tgforms
            if tgforms.worth(msg) and tgforms.file_kind(tgforms.doc_file(getattr(msg.media, 'document', None))) != 'file':
                self.leads[(msg.chat_id, msg.id)] = msg
                self.leads.move_to_end((msg.chat_id, msg.id))
                while len(self.leads) > 300:
                    self.leads.popitem(last=False)
        except Exception as exc:
            self.log('lead: %r' % exc)

    def _join_file(self):
        return os.path.join(os.path.dirname(os.path.abspath(str(self.session_path))), 'tgjoins.json')

    def joins(self):
        if self._joins is None:
            try:
                with open(self._join_file(), 'r') as fh:
                    self._joins = dict((int(k), v) for k, v in json.load(fh).items())
            except (OSError, ValueError, AttributeError):
                self._joins = {}
        return self._joins

    def join_add(self, rec):
        num = zlib.crc32(json.dumps(rec['segs'], sort_keys=True).encode('utf-8')) % 2000000000 + 1
        rows = self.joins()
        if num not in rows:
            rows[num] = rec
            for k in list(rows)[:-60]:
                del rows[k]
            try:
                with open(self._join_file(), 'w') as fh:
                    json.dump(rows, fh)
            except OSError as exc:
                self.log('joined files: %r' % exc)
        return num

    def joined(self, chat_id, msg_id):
        if int(chat_id) != -7:                 # tgforms.JOIN_CHAT
            return None
        rec = self.joins().get(int(msg_id))
        if rec is None:
            raise TGError('joined file unknown - search again')
        return rec

    async def _join_read(self, rec, offset, size, chunk):
        from . import tgforms
        out = b''
        for i, off, n in tgforms.ranges(rec['segs'], offset, size):
            seg = rec['segs'][i]
            while n > 0:
                key = (seg['chat'], seg['id'], off // chunk)
                task = self._join_parts.get(key)
                if task is None or (task.done() and (task.cancelled() or task.exception())):
                    task = self._join_parts[key] = asyncio.ensure_future(self.read_chunk(key[0], key[1], key[2], chunk))
                    while len(self._join_parts) > 6:
                        self._join_parts.popitem(last=False)
                data = (await asyncio.shield(task))[off % chunk:][:n]        # (two neighbours share this chunk)
                if not data:
                    raise TGError('joined file: a part is shorter than before')
                out += data
                off, n = off + len(data), n - len(data)
        return out

    async def get_message(self, chat_id, msg_id, refresh=False):
        key = (int(chat_id), int(msg_id))
        if key in self._virtual:
            if refresh:
                raise TGError('inline file expired - search again')
            return self._virtual[key]
        if not refresh and key in self._docs:
            return self._docs[key]
        msg = await self.client.get_messages(int(chat_id), ids=int(msg_id))
        if not msg or not msg.file:
            raise TGError('message not found')
        self._remember(msg)
        return msg

    async def file_info(self, chat_id, msg_id):
        rec = self.joined(chat_id, msg_id)
        if rec is not None:
            return {'chat_id': int(chat_id), 'msg_id': int(msg_id), 'file': rec['name'], 'size': rec['size'], 'mime': rec['mime'], 'duration': 0,
                    'caption': '', 'chat_title': '', 'chat_kind': '', 'chat_username': None, 'date': 0, 'width': 0, 'height': 0,
                    'doc_id': None, 'is_video_attr': True}
        msg = await self.get_message(chat_id, msg_id)
        return self._to_cand(msg)

    # ---- 3.3.1: pacing. Telegram answers too many file requests at once with FLOOD_WAIT (seconds to tens of
    # seconds). Eight requests were always sent side by side; every one that hit the limit slept by itself while
    # the others kept asking - and kept the limit alive, so the picture froze again every few seconds. Now a
    # flood wait closes one shared gate for everybody, and the number of requests sent side by side is halved
    # (never below 2) and grows back by one for every 40 parts that came through cleanly.
    #
    # 3.3.5, measured against a real (non-Premium) account:
    #   * a part of a file that nobody read lately arrives at about 4.3 MB/s, however it is asked for: 2.2 MB/s with
    #     one request at a time, 3.8 with two, 4.2 with four, 4.3 with eight or twelve - on ONE connection. More
    #     connections add nothing.
    #   * parts that were read a moment ago (the player opening a file reads its start, its end and its start again;
    #     a jump back) arrive at 7-9 MB/s - and THAT is what Telegram answers with FLOOD_WAIT: the account is held to
    #     an average rate, and every wait is 1-3 s without a single byte.
    #   * requests that were cancelled after a seek are still answered by the server. They were not counted, so the
    #     real load right after the player opened a file or jumped was twice the counted one.
    # So: (1) one counter of what is really on the wire - a cancelled request keeps its slot until its answer came,
    # and in the queue in front of it a cancelled request costs nothing; (2) the part a player is blocked on jumps
    # that queue; (3) after a flood wait the engine paces itself: it keeps to three quarters of the rate that was
    # refused and feels its way up again slowly, so the stream runs evenly instead of fast - stop - fast.
    def _pace_init(self):
        if not hasattr(self, '_cap'):
            # 4 on the wire reach the full speed; more only makes every single answer slower (they share the same
            # stream), which is felt as a longer wait after a jump
            self._cap_max = max(3, min(8, self.parallel))
            self._cap = self._cap_max
            self._ceiling = self._cap_max
            self._ceiling_at = 0.0
            self._running = 0
            self._gate = 0.0
            self._gate_timer = None
            self._clean = 0
            self._seq = 0
            self._waitq = []              # [priority, sequence, future, chunk key, bytes]
            self._urgent = set()          # chunk keys a player is blocked on right now
            # bytes/s we allow ourselves (0 = no limit). A non-Premium account starts at the rate such accounts are
            # allowed over time: without it the very first seconds of a film (data Telegram has "warm" comes at
            # 7-9 MB/s) ran into a flood wait - a 2-3 s freeze right after the picture appeared.
            premium = bool(getattr(getattr(self, 'me', None), 'premium', False))
            self._rate = float(getattr(self, 'rate_hint', 0) or (0 if premium else self.RATE_FIRST))
            self._dropped = set()         # chunk keys given up after a seek before their parts were queued
            self._low = set()             # chunk keys of connections the player left behind: served last
            self._rate_at = time.time()
            self._tokens = 0.0
            self._tok_at = time.time()
            self._rate_timer = None
            self._recent = collections.deque(maxlen=96)                # (time, bytes) of the answers
            self.floods = 0

    RATE_MIN = 3.0 * 1048576             # a 1080p film needs 1-2 MB/s; slower than this helps nobody
    RATE_FIRST = 4.5 * 1048576            # measured: what a non-Premium account gets over time
    HEDGE_AFTER = 3.0                     # s without an answer for the chunk a player waits for -> asked twice
    RATE_FREE = 12 * 1048576              # paced above this = no pacing

    def sustained_rate(self):
        """bytes per second the account is being served over time; 0 = not limited (Premium, nothing refused yet)"""
        self._pace_init()
        if self._rate:
            return max(self._rate, self.RATE_MIN)
        premium = bool(getattr(getattr(self, 'me', None), 'premium', False))
        return 0 if premium else self.RATE_FIRST

    def pace_info(self):
        self._pace_init()
        return {'on_wire': self._running, 'waiting': len(self._waitq), 'urgent': len(self._urgent),
                'limit': self._cap, 'rate_mb': round(self._rate / 1048576.0, 2), 'floods': self.floods,
                'asked_twice': getattr(self, 'hedges', 0)}

    def _recent_rate(self, window=4.0):
        if not self._recent:
            return 0.0
        end = self._recent[-1][0]                 # up to the last answer: a closed gate is not "slow"
        rows = [r for r in self._recent if end - r[0] <= window]
        if len(rows) < 3:
            return 0.0
        return sum(r[1] for r in rows[1:]) / max(0.3, end - rows[0][0])

    def _flood(self, seconds):
        self._pace_init()
        self.floods += 1
        now = time.time()
        burst = now < self._gate                  # the gate is already closed: the same burst answers again
        self._gate = max(self._gate, now + seconds + 0.5)
        self._clean = 0
        old = self._cap
        if not burst:
            seen = self._recent_rate()
            at_floor = bool(self._rate) and self._rate <= self.RATE_MIN + 1
            new = 0.75 * seen if seen else (0.75 * self._rate if self._rate else 3.0 * 1048576)
            if self._rate:
                new = min(new, 0.85 * self._rate)
            else:
                new = min(new, self.RATE_FIRST)   # the first refusal: straight to what such accounts are allowed
            self._rate = max(self.RATE_MIN, new)
            self._rate_at = now
            self._tokens = 0.0
            self._tok_at = self._gate
            if at_floor:
                # the pace is what answers a flood wait; fewer requests side by side only make every answer
                # slower. They are cut only when even a slow pace is refused.
                self._ceiling = max(3, self._cap - 1)
                self._cap = self._ceiling
            getattr(self, 'info', self.log)(
                'Telegram asked to wait %ss (flood limit) at %.1f MB/s: paced to %.1f MB/s, %d -> %d requests side by side' % (
                    seconds, seen / 1048576.0, self._rate / 1048576.0, old, self._cap))
            hook = getattr(self, 'on_rate', None)
            if hook:
                try:
                    hook(self._rate)
                except Exception:
                    pass
        self._ceiling_at = now

    def _pump(self):
        """hands free slots to the waiting requests: a part somebody is blocked on first, then by arrival"""
        now = time.time()
        loop = getattr(self, 'loop', None) or asyncio.get_event_loop()
        if now < self._gate:
            if self._gate_timer is None:
                self._gate_timer = loop.call_later(self._gate - now + 0.02, self._gate_open)
            return
        if self._rate:
            self._tokens = min(2 * 1048576.0, self._tokens + max(0.0, now - self._tok_at) * self._rate)
            self._tok_at = now
        while self._waitq:
            item = min(self._waitq, key=lambda it: (0 if it[3] in self._urgent else (3 if it[3] in self._low else it[0]),
                                                    it[1]))
            urgent = item[3] in self._urgent
            # the chunk a player is blocked on may go out next to a full wire (two extra requests are far below
            # what Telegram refuses): it must not wait for read-ahead of a position the player has left
            # ... and a link test is a 128 KB sample: a dozen of them next to each other is nothing (they used to
            # queue four at a time - 6 s for 13 links)
            small = item[0] >= 2 and 0 < item[4] <= 131072
            if self._running >= self._cap + (2 if urgent else (6 if small else 0)):
                break
            if self._rate and self._tokens <= 0.0:
                # the budget of this moment is spent: continue when it is back. (No borrowing for the waited-for
                # chunk: a player that reads without a pause always waits for one, the debt never ended and the
                # read-ahead got nothing - one chunk at a time, 1.5 MB/s. The budget holds 2 MB, enough for the
                # chunk after a jump to leave at once; being first in the queue is its whole privilege.)
                if self._rate_timer is None:
                    self._rate_timer = loop.call_later(max(0.02, -self._tokens / self._rate + 0.01), self._rate_open)
                break
            self._waitq.remove(item)
            if item[2].done():
                continue
            self._running += 1
            if self._rate:
                self._tokens -= item[4]
            item[2].set_result(True)

    def _gate_open(self):
        self._gate_timer = None
        self._pump()

    def _rate_open(self):
        self._rate_timer = None
        self._pump()

    def bump(self, key, on=True):
        """called from the HTTP threads: a player waits for this chunk (on) / no longer does (off)"""
        if not self.loop:
            return

        def apply():
            self._pace_init()
            if on:
                self._urgent.add(key)
                self._low.discard(key)
                self._pump()
            else:
                self._urgent.discard(key)
        try:
            self.loop.call_soon_threadsafe(apply)
        except RuntimeError:
            pass

    def lower(self, key):
        """called from the HTTP threads: this chunk is for a connection the player has left behind (after a jump it
        keeps the old one open and goes on reading it slowly). It is fetched after everything the live picture
        needs - three connections used to share the stream equally and the picture got a third of it."""
        if not self.loop:
            return

        def apply():
            self._pace_init()
            if len(self._low) > 400:
                self._low.clear()
            self._low.add(key)
        try:
            self.loop.call_soon_threadsafe(apply)
        except RuntimeError:
            pass

    def drop(self, key):
        """called from the HTTP threads after a seek: the parts of this chunk that still WAIT are given up. What is
        already on the wire is left to finish - Telegram sends it anyway, and the chunk then lands in the cache
        (a player that opens a file reads the start, the end and the start again)."""
        if not self.loop:
            return

        def apply():
            self._pace_init()
            self._dropped.add(key)        # ... and parts of it that are queued a moment later are refused as well
            if len(self._dropped) > 400:
                self._dropped.clear()
            for item in [it for it in self._waitq if it[3] == key]:
                item[2].cancel()
        try:
            self.loop.call_soon_threadsafe(apply)
        except RuntimeError:
            pass

    async def _slot(self, prio, key, size=0):
        self._pace_init()
        if key is not None and key in self._dropped and key not in self._urgent:
            raise asyncio.CancelledError()
        self._seq += 1
        fut = asyncio.get_event_loop().create_future()
        item = [prio, self._seq, fut, key, size]
        self._waitq.append(item)
        self._pump()
        try:
            await fut
        except asyncio.CancelledError:
            if item in self._waitq:
                self._waitq.remove(item)          # never sent: costs nothing
            elif fut.done() and not fut.cancelled():
                self._running -= 1                # the slot had just been granted
                self._tokens += size
                self._pump()
            raise

    async def _read_part(self, msg, offset, size, took=None, prio=1, key=None):
        await self._slot(prio, key, size)
        # from here on the request is on the wire: if the caller is cancelled (a seek) the request still runs to its
        # end in the background and keeps its slot until then - that is what Telegram counts
        task = self._spawn(self._on_wire(msg, offset, size, took))
        if key is None:
            return await asyncio.shield(task)
        # the chunk of a player: now and then Telegram takes many seconds for one answer (measured: 7 s and 15 s
        # for a single part while the neighbours took 0.4 s). If a player is blocked on it, the same part is asked
        # for a second time and whichever answer comes first is used.
        done, _ = await asyncio.wait({task}, timeout=self.HEDGE_AFTER)
        if done:
            return task.result()
        if key not in self._urgent:
            return await asyncio.shield(task)
        self.hedges = getattr(self, 'hedges', 0) + 1
        getattr(self, 'info', self.log)('no answer for %.0fs for the part the player waits for (chunk %s): asked again' % (
            self.HEDGE_AFTER, key[2]))
        self._running += 1
        second = self._spawn(self._on_wire(msg, offset, size, None))
        pending = {task, second}
        last_exc = None
        while pending:
            done, pending = await asyncio.wait(pending, return_when=asyncio.FIRST_COMPLETED)
            for d in done:
                if d.cancelled():
                    continue
                if d.exception() is None:
                    return d.result()
                last_exc = d.exception()
        if last_exc is not None:
            raise last_exc
        raise asyncio.CancelledError()

    def _spawn(self, coro):
        """A request on the wire runs as its own task. The loop keeps only a weak reference to a task: once the
        caller was cancelled (a seek, a link test that ran out of time) nothing held it any more, Python could
        throw it away half-way ("Task was destroyed but it is pending") and its slot was given back from whatever
        thread did the cleaning. The engine holds it until it is done."""
        if not hasattr(self, '_tasks'):
            self._tasks = set()
        task = asyncio.ensure_future(coro)
        self._tasks.add(task)

        def done(t):
            self._tasks.discard(t)
            t.cancelled() or t.exception()
        task.add_done_callback(done)
        return task

    async def _lag_watch(self):
        """3.3.5: this loop shares Kodi's Python lock with every other add-on. When one of them keeps it for seconds
        the stream stands still although Telegram answers - the log then says so, instead of leaving a mystery."""
        told = 0.0
        while True:
            t = time.time()
            await asyncio.sleep(0.5)
            lag = time.time() - t - 0.5
            if lag > 1.5 and time.time() - told > 10:
                told = time.time()
                getattr(self, 'info', self.log)('the engine was held up for %.1fs (Kodi or another add-on kept Python busy)' % lag)

    async def _on_wire(self, msg, offset, size, took):
        t0 = time.time()
        try:
            data = await self._read_part_now(msg, offset, size, took)
            now = time.time()
            if now - t0 > 4 and size > 131072:        # (a link test of a file nobody opened lately is often slow)
                getattr(self, 'info', self.log)('slow answer from Telegram: %.1fs for one part at %d MB (%d on the wire, %d waiting)' % (
                    now - t0, offset // 1048576, self._running, len(self._waitq)))
            self._recent.append((now, len(data or b'')))
            if self._rate and now - self._rate_at > 10:
                # 10 s without a flood wait: a little faster is tried; far above anything Telegram refused the
                # pacing is switched off again
                self._rate += 262144
                self._rate_at = now
                if self._rate >= self.RATE_FREE:
                    self._rate = 0.0
            return data
        finally:
            self._running -= 1
            self._pump()
    async def _read_part_now(self, msg, offset, size, took=None):
        from telethon import errors
        t0 = time.time()
        try:
            async for data in self.client.iter_download(msg.media, offset=offset, request_size=size,
                                                        chunk_size=size, limit=1):
                self._clean += 1
                if self._clean >= 60:
                    self._clean = 0
                    if self._ceiling < self._cap_max and time.time() - self._ceiling_at > 900:
                        self._ceiling += 1        # a quarter of an hour without a flood wait: one more is tried
                        self._ceiling_at = time.time()
                    if self._cap < self._ceiling:
                        self._cap += 1
                return bytes(data)
        except errors.FloodWaitError as exc:
            self._flood(int(getattr(exc, 'seconds', 5) or 5))
            raise
        finally:
            if took is not None:      # 3.3: seconds of the download itself (no queueing)
                took.append(time.time() - t0)
        return b''

    async def read_head(self, chat_id, msg_id, size=131072, timed=False):
        """First bytes of a file (link test): one small request, cheap even with slow crypto.
        3.3: timed=True returns (data, seconds the download itself took)."""
        rec = self.joined(chat_id, msg_id)
        if rec is not None:
            t0 = time.time()
            data = await self._join_read(rec, 0, size, CHUNK)
            return (data, time.time() - t0) if timed else data
        from telethon import errors
        took = []
        msg = await self.get_message(chat_id, msg_id)
        try:
            data = await self._read_part(msg, 0, size, took, prio=2)
        except errors.FileReferenceExpiredError:
            msg = await self.get_message(chat_id, msg_id, refresh=True)
            del took[:]
            data = await self._read_part(msg, 0, size, took, prio=2)
        except errors.FloodWaitError as exc:
            if exc.seconds > 8:
                raise
            del took[:]                    # 3.3.5: a short flood wait is not a dead link - once more behind the gate
            data = await self._read_part(msg, 0, size, took, prio=2)
        return (data, took[-1] if took else 0.0) if timed else data

    async def read_chunk(self, chat_id, msg_id, index, chunk=CHUNK):
        """Download chunk #index (1 MiB aligned) as two concurrent 512 KiB requests (Telethon clamps
        request_size to 512 KiB).  Retries reference expiry, flood waits and transient errors."""
        rec = self.joined(chat_id, msg_id)
        if rec is not None:
            return await self._join_read(rec, index * chunk, chunk, chunk)
        from telethon import errors
        attempt = 0
        refresh = False
        while True:
            attempt += 1
            msg = await self.get_message(chat_id, msg_id, refresh=refresh)
            try:
                base = index * chunk
                size = (msg.file.size if msg.file else 0) or 0
                if size and base >= size:
                    return b''
                key = (int(chat_id), int(msg_id), int(index))
                if attempt == 1:
                    self._pace_init()
                    self._dropped.discard(key)     # a new request for this chunk: an older "given up" is void
                if size and base + PART >= size:
                    return await self._read_part(msg, base, PART, key=key)
                parts = await asyncio.gather(self._read_part(msg, base, PART, key=key),
                                             self._read_part(msg, base + PART, PART, key=key))
                if len(parts[0]) < PART:   # end of file reached inside the first half
                    return parts[0]
                return parts[0] + parts[1]
            except errors.FileReferenceExpiredError:
                refresh = True
            except errors.FloodWaitError as exc:
                if exc.seconds > 60 or attempt > 3:
                    raise
                # 3.3.1: the shared gate (see _flood) already holds every request back for exc.seconds - no
                # extra sleep here, the retry simply queues at the gate with the others
                pass
            except (ConnectionError, asyncio.TimeoutError, OSError) as exc:
                if attempt > 3:
                    raise
                self.log('chunk %s retry: %s' % (index, exc))
                await asyncio.sleep(0.5 * attempt)
            if attempt > 4:
                raise TGError('chunk %d failed' % index)
