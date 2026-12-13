// assets/folia_shell.js — Android 壳的注入脚本（由 MainActivity 在返回 index.html 时内联进 <head>）。
// 职责：
//   1. 提供 window.Capacitor.Plugins.FoliaNative（sonnet 网页层的原生插件入口）；
//   2. 把 navigator.mediaSession 换成转发到原生 MediaSession 服务的 shim；
//   3. 回调通道 __foliaResolve / __foliaMediaDispatch。
(function () {
    'use strict';

    var seq = 0;
    var pending = {};

    function nativeCall(method, options) {
        return new Promise(function (resolve, reject) {
            var id = 'c' + (++seq);
            pending[id] = { resolve: resolve, reject: reject };
            try {
                window.FoliaNativeHost.call(id, method, JSON.stringify(options || {}));
            } catch (e) {
                delete pending[id];
                reject(e);
            }
        });
    }

    window.__foliaResolve = function (id, err, data) {
        var p = pending[id];
        if (!p) return;
        delete pending[id];
        if (err) { p.reject(new Error(err && err.message ? err.message : String(err))); }
        else { p.resolve(data); }
    };

    // ---- Capacitor 等身替身 ----
    window.Capacitor = window.Capacitor || {};
    window.Capacitor.isNativePlatform = function () { return true; };
    window.Capacitor.getPlatform = function () { return 'android'; };
    window.Capacitor.Plugins = window.Capacitor.Plugins || {};
    window.Capacitor.Plugins.FoliaNative = new Proxy({}, {
        get: function (target, prop) {
            return function (options) { return nativeCall(String(prop), options); };
        }
    });

    // Spotify 登录：原生侧用应用内 WebView 走 Spotify 自己的登录页，登录后拿 sp_dc
    // 换 Web Player token。方法名对齐 src/services/onlineMusic/spotify/spotifyNative.ts。
    window.Capacitor.Plugins.FoliaSpotify = {
        signIn: function (options) { return nativeCall('spotifySignIn', options); },
        refresh: function (options) { return nativeCall('spotifyRefresh', options); },
        status: function (options) { return nativeCall('spotifyStatus', options); }
    };

    // ---- 系统栏避让 ----
    // Android WebView 的 env(safe-area-inset-*) 只报挖孔不报系统栏，基本不可信；
    // 避让量由原生算好（系统栏与挖孔安全区取大，已换算成 CSS px）推下来，
    // 这里写到 documentElement 的 CSS 变量上（--folia-safe-area-top/bottom），
    // 应用布局按变量让开状态栏、手势条和挖孔。
    //
    // 注意：data-folia-native 只加不减。沉浸式页面（歌词页）系统栏隐藏后避让量确实会
    // 变成 0，但「这是安卓壳」这个事实没变；一旦把属性摘掉，手机布局/安全区 CSS 全部
    // 失效，退出沉浸页后就再也回不来了。
    //
    // 首帧先给一个保守值（24/16），原生第一次 onApplyWindowInsets 后立刻覆盖成精确值，
    // 避免 WebView 首帧在状态栏下面闪一下。
    (function seedNativeInsets() {
        try {
            var root = document.documentElement;
            root.setAttribute('data-folia-native', 'true');
            if (!root.style.getPropertyValue('--folia-safe-area-top')) {
                root.style.setProperty('--folia-safe-area-top', '24px');
            }
            if (!root.style.getPropertyValue('--folia-safe-area-bottom')) {
                root.style.setProperty('--folia-safe-area-bottom', '16px');
            }
        } catch (e) { }
    })();

    // 横向偏移兜底：输入框获得焦点或某个超宽楼层把文档撑出视口时，WebView 会把整页
    // 横向滚动一段，看起来就是「页面整体向左偏」。这里一旦发现横向滚动就立刻归零。
    (function clampHorizontalScroll() {
        function clamp() {
            if (window.scrollX !== 0) window.scrollTo(0, window.scrollY);
        }
        window.addEventListener('scroll', clamp, { passive: true });
        window.addEventListener('focusin', function () { setTimeout(clamp, 0); }, true);
    })();

    var insetsSeeded = false;
    window.__foliaSetPhoneInsets = function (payload) {
        try {
            var top = Math.max(0, Math.min(Number(payload && payload.top) || 0, 200));
            var bottom = Math.max(0, Math.min(Number(payload && payload.bottom) || 0, 200));
            var root = document.documentElement;
            root.setAttribute('data-folia-native', 'true');
            // 原生第一次上报前保留保守种子值，避免 0 值把首帧顶到状态栏里。
            if (!insetsSeeded && top <= 0 && bottom <= 0) return;
            insetsSeeded = true;
            root.style.setProperty('--folia-safe-area-top', top + 'px');
            root.style.setProperty('--folia-safe-area-bottom', bottom + 'px');
        } catch (e) { }
    };

    // ---- 系统栏图标对比度上报 ----
    // 系统栏不再由原生刷纯色背景（那会变成一块死板的黑/白），而是透出网页自己的
    // 主题背景。这里只负责把「状态栏下方实际是什么颜色」告诉原生，原生据此把图标
    // 切成深色或浅色，保证任何主题下都清晰可读。
    var lastBackdrop = '';
    function topPaintedColor() {
        // 采样点放在安全区下方：状态栏那一小块现在盖着一层渐变 scrim，采样它只会得到
        // 透明/黑色，图标会一直保持白色。取真正页面内容的颜色才能正确切换深浅。
        var safeTop = parseFloat(getComputedStyle(document.documentElement)
            .getPropertyValue('--folia-safe-area-top')) || 0;
        var y = Math.min(Math.max(8, safeTop + 12), Math.max(8, window.innerHeight - 8));
        var el = document.elementFromPoint(Math.max(1, Math.floor(window.innerWidth / 2)), y);
        var guard = 0;
        while (el && guard++ < 12) {
            var cs = window.getComputedStyle(el);
            var c = cs.backgroundColor;
            if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
            var img = cs.backgroundImage;
            if (img && img !== 'none') {
                var m = img.match(/rgba?\([^)]+\)/);
                if (m) return m[0];
            }
            el = el.parentElement;
        }
        return '';
    }
    function reportBackdrop() {
        try {
            var color = topPaintedColor() || getComputedStyle(document.body).backgroundColor;
            if (color && color !== lastBackdrop) {
                lastBackdrop = color;
                window.FoliaNativeHost.call('b' + (++seq), 'setWindowBackdrop', JSON.stringify({ color: color }));
            }
        } catch (e) { }
    }
    if (window.FoliaNativeHost) {
        reportBackdrop();
        setInterval(reportBackdrop, 1000);
    }

    // ---- 深浅色跟随：prefers-color-scheme shim ----
    // WebView 自带的深色检测（force dark / 系统深色上报）不可靠，原生侧把系统明暗
    // （window.__foliaSystemLight）注入进来并在变化时推送；这里让页面读到的
    // matchMedia('(prefers-color-scheme: ...)') 以注入值为准。
    (function () {
        var systemLight = window.__foliaSystemLight !== false;
        var listeners = [];
        var proto = MediaQueryList.prototype;
        var origMatches = Object.getOwnPropertyDescriptor(proto, 'matches');
        var origAddListener = proto.addEventListener;
        var origRemoveListener = proto.removeEventListener;

        window.__foliaSetSystemLight = function (light) {
            light = !!light;
            if (light === systemLight) return;
            systemLight = light;
            listeners.forEach(function (entry) { entry.cb({
                matches: entry.query === 'light' ? light : !light,
                media: '(prefers-color-scheme: ' + entry.query + ')'
            }); });
        };

        // matchesFor 只认我们包过的 color-scheme 查询；其余查询走原生 getter。
        function matchesFor(query) {
            return query === 'light' ? systemLight : query === 'dark' ? !systemLight : null;
        }

        Object.defineProperty(proto, 'matches', {
            get: function () {
                var m = matchesFor(String(this._foliaQuery || ''));
                return m === null && origMatches ? origMatches.get.call(this) : m;
            },
            configurable: true,
        });

        var origMql = window.matchMedia;
        window.matchMedia = function (queryString) {
            var mql = origMql.call(window, queryString);
            var q = /prefers-color-scheme\s*:\s*(light|dark)/i.exec(String(queryString || ''));
            if (!q) return mql;
            mql._foliaQuery = q[1].toLowerCase();
            return mql;
        };

        if (origAddListener) {
            proto.addEventListener = function (type, cb) {
                if (type !== 'change' || !this._foliaQuery) return origAddListener.call(this, type, cb);
                listeners.push({ mql: this, cb: cb });
            };
            proto.removeEventListener = function (type, cb) {
                if (type !== 'change' || !this._foliaQuery) return origRemoveListener.call(this, type, cb);
                listeners = listeners.filter(function (e) { return !(e.mql === this && e.cb === cb); }, this);
            };
        }
        // 老式 addListener / removeListener API 也补上，防止某些依赖检测库走旧路径。
        proto.addListener = function (cb) {
            if (!this._foliaQuery) return;
            listeners.push({ mql: this, cb: cb });
        };
        proto.removeListener = function (cb) {
            listeners = listeners.filter(function (e) { return !(e.mql === this && e.cb === cb); }, this);
        };
    })();

    // ---- 自修复：错误记录 + 开屏卡死看门狗 ----
    // 之前探索页崩溃会留下「黑屏 + 崩溃页签被记住 → 每次打开都黑」的死循环。
    // 这里做两件事：
    //   1. 把致命错误记进 folia_last_error（应用内错误边界的恢复界面会显示它）；
    //   2. 开屏遮罩超过 14 秒还没消失就判定启动卡死：清掉记住的页签自动重启一次；
    //      连续两次都卡死，说明环境有更深的问题，重启时不再清理、交给应用内恢复界面。
    var LAST_ERROR_KEY = 'folia_last_error';
    var FAILURES_KEY = 'folia_boot_failures';
    var LAST_TAB_KEY = 'last_home_view_tab';

    function recordError(message) {
        try { localStorage.setItem(LAST_ERROR_KEY, String(message || '').slice(0, 300)); } catch (e) { }
    }
    window.addEventListener('error', function (e) {
        recordError(e && e.message ? e.message : 'unknown error');
    });
    window.addEventListener('unhandledrejection', function (e) {
        var reason = e && e.reason;
        recordError(reason && (reason.message || reason.toString()) ? (reason.message || reason.toString()) : 'unhandled rejection');
    });

    function splashGone() {
        var splash = document.getElementById('app-splash');
        return !splash || splash.classList.contains('is-hiding');
    }

    setTimeout(function () {
        if (splashGone()) {
            // 启动正常：清掉故障计数，下次卡死仍按首次处理。
            try { localStorage.removeItem(FAILURES_KEY); } catch (e) { }
            return;
        }
        try {
            var failures = (parseInt(localStorage.getItem(FAILURES_KEY) || '0', 10) || 0) + 1;
            localStorage.setItem(FAILURES_KEY, String(failures));
            // 忘掉上次停留的页签：别再自动落回崩溃页面。
            localStorage.removeItem(LAST_TAB_KEY);
            if (failures <= 2) {
                // 只自动救一次到两次；之后停在现场，让应用内错误界面（如果有）接管。
                window.location.reload();
            }
        } catch (e) { }
    }, 14000);

    // ---- MediaSession shim ----
    // WebView 的 MediaSession API 接不到系统锁屏/通知，这里整体替换成原生转发。
    if (!window.MediaMetadata) {
        window.MediaMetadata = function (init) {
            this.title = (init && init.title) || '';
            this.artist = (init && init.artist) || '';
            this.album = (init && init.album) || '';
            this.artwork = (init && init.artwork) || [];
        };
    }

    var handlers = {};
    var clock = { position: 0, duration: 0 };
    var session = {
        _meta: null,
        _pb: 'none',
        fire: function (action) {
            var h = handlers[action];
            if (!h) return;
            try {
                var r = h();
                // 处理器多为 async：同步 try/catch 接不住它的 rejection，这里补一手，
                // 失败原因带上动作名打进控制台（应用内日志面板能看到）。
                if (r && typeof r.catch === 'function') {
                    r.catch(function (e) {
                        console.error('[FoliaMediaDispatch] ' + action + ' handler failed: '
                            + (e && (e.stack || e.message) || e));
                    });
                }
            } catch (e) {
                console.error('[FoliaMediaDispatch] ' + action + ' handler failed: '
                    + (e && (e.stack || e.message) || e));
            }
        }
    };
    function utf8Decode(b64) {
        try {
            var bin = atob(b64);
            var bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            if (window.TextDecoder) return new TextDecoder('utf-8').decode(bytes);
            return decodeURIComponent(escape(bin));
        } catch (e) { return ''; }
    }
    window.__foliaMediaDispatch = function (b64) {
        var action = utf8Decode(b64);
        if (action.indexOf('seek:') === 0) {
            var h = handlers['seekto'];
            if (h) {
                try { h({ seekTime: parseFloat(action.slice(5)) / 1000.0, fastSeek: false }); }
                catch (e) { console.error('[FoliaMediaDispatch] seekto handler failed: ' + (e && (e.stack || e.message) || e)); }
            }
            return;
        }
        session.fire(action);
    };
    function metaPayload(m) {
        var art = m && m.artwork && m.artwork.length > 0 && m.artwork[0] && m.artwork[0].src || '';
        return {
            title: (m && m.title) || '',
            artist: (m && m.artist) || '',
            album: (m && m.album) || '',
            artworkUrl: art,
            duration: clock.duration
        };
    }
    Object.defineProperties(session, {
        metadata: {
            get: function () { return this._meta; },
            set: function (m) {
                this._meta = m;
                try { window.FoliaNativeHost.call('m' + (++seq), 'mediaSetMetadata', JSON.stringify(metaPayload(m))); } catch (e) { }
            }
        },
        playbackState: {
            get: function () { return this._pb; },
            set: function (v) {
                this._pb = v;
                try {
                    if (v === 'none') {
                        window.FoliaNativeHost.call('m' + (++seq), 'mediaStop', '{}');
                    } else {
                        window.FoliaNativeHost.call('m' + (++seq), 'mediaSetPlayback',
                            JSON.stringify({ playing: v === 'playing', position: clock.position }));
                    }
                } catch (e) { }
            }
        }
    });
    session.setPositionState = function (ps) {
        if (!ps) return;
        clock.position = ps.position || 0;
        clock.duration = ps.duration || 0;
        try { window.FoliaNativeHost.call('m' + (++seq), 'mediaSetPosition', JSON.stringify({ position: clock.position, duration: clock.duration })); } catch (e) { }
    };
    session.setActionHandler = function (action, handler) {
        if (handler) handlers[action] = handler;
        else delete handlers[action];
    };

    try {
        var existing = Object.getOwnPropertyDescriptor(navigator, 'mediaSession');
        if (!existing || existing.configurable) {
            Object.defineProperty(navigator, 'mediaSession', { value: session, configurable: true, writable: true });
        } else {
            navigator.mediaSession = session;
        }
    } catch (e) {
        try { navigator.mediaSession = session; } catch (e2) { }
    }
})();
