// ============================================================
// LocalAudioServer —— 本机 HTTP 服务 / 音频代理（单例）
// 导航（按方法名搜索）：
//   start 启动返回端口 · registerRemote/unregisterRemote 远端代理token
//   handle 请求处理(本地文件/远端代理)
//   copyToPrivate 导入 · deleteImported 删除
// 详细模块地图见本目录 README.md
// ============================================================
package com.folia.android;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Log;
import android.webkit.MimeTypeMap;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 本地音频服务（v11，学 folia-sonnet 的 LocalAudioServer）：
 * 一个只绑回环地址的极简 HTTP 服务，把「手机曲库 / 导入副本」里的音频按 ref 喂给
 * WebView 的 <audio>。歌曲在库里只存 ref 不存完整 URL——端口每次启动都会变，
 * 存 URL 重启后就全放不了了。
 *
 * ref 形态：
 *   m_<mediaStoreId>  直接按 id 现读用户的 MediaStore 原文件（不复制）；
 *   f_<文件名>        App 私有 media 目录里的导入副本（挑选导入走这里，播放与权限脱钩）。
 *
 * 支持 Range（进度条拖动必用），响应带 CORS 头——WebView 里 WebAudio 连媒体元素源时
 * 要跨域取数，没有这个头整个图会静音。
 */
public final class LocalAudioServer {

    private static final String TAG = "LocalAudioServer";
    private static final List<String> AUDIO_EXTENSIONS = buildAudioExtensions();

    private static List<String> buildAudioExtensions() {
        List<String> list = new ArrayList<>();
        for (String ext : new String[]{"mp3", "flac", "m4a", "aac", "ogg", "opus", "wav", "wma", "ape", "dsf", "aiff", "alac"}) {
            list.add(ext);
        }
        return list;
    }

    private static LocalAudioServer instance;

    public static synchronized LocalAudioServer get() {
        if (instance == null) instance = new LocalAudioServer();
        return instance;
    }

    private ServerSocket serverSocket;
    private ExecutorService pool;
    private int port;
    private final File mediaDir;

    /** 远端直链代理表：token -> 远端地址（Suno / 汽水音乐等）。 */
    private final Map<String, RemoteEntry> remoteEntries = new ConcurrentHashMap<>();
    private final AtomicLong remoteSeq = new AtomicLong();

    private static final class RemoteEntry {
        final String url;
        final Map<String, String> headers;
        RemoteEntry(String url, Map<String, String> headers) {
            this.url = url;
            this.headers = headers != null ? headers : new LinkedHashMap<>();
        }
    }

    private LocalAudioServer() {
        File base = MainActivity.getInstance() != null
                ? MainActivity.getInstance().getFilesDir()
                : null;
        mediaDir = base != null ? new File(base, "media") : new File("media");
        //noinspection ResultOfMethodCallIgnored
        mediaDir.mkdirs();
    }

    /** 开机即起；重复调用安全。返回端口（0 = 起失败，网页侧按不可用兜底）。 */
    public synchronized int start() {
        if (serverSocket != null && !serverSocket.isClosed()) return port;
        try {
            serverSocket = new ServerSocket(0, 64, java.net.InetAddress.getByName("127.0.0.1"));
            port = serverSocket.getLocalPort();
            pool = Executors.newCachedThreadPool();
            Thread acceptor = new Thread(() -> {
                while (serverSocket != null && !serverSocket.isClosed()) {
                    try {
                        Socket socket = serverSocket.accept();
                        pool.execute(() -> handle(socket));
                    } catch (Exception e) {
                        if (serverSocket != null && !serverSocket.isClosed()) {
                            Log.w(TAG, "accept failed: " + e);
                        }
                    }
                }
            }, "folia-local-audio");
            acceptor.setDaemon(true);
            acceptor.start();
            Log.i(TAG, "listening on 127.0.0.1:" + port);
            return port;
        } catch (Exception e) {
            Log.e(TAG, "start failed", e);
            port = 0;
            return 0;
        }
    }

    public synchronized int getPort() {
        return port;
    }

    public File getMediaDir() {
        return mediaDir;
    }

    // ---- 远端直链代理 ----

    /**
     * 登记一个远端音频地址，返回本机代理 URL。同一个地址会复用 token，
     * 避免播放器反复注册导致表无限增长。
     */
    public String registerRemote(String url, Map<String, String> headers) {
        for (Map.Entry<String, RemoteEntry> entry : remoteEntries.entrySet()) {
            if (entry.getValue().url.equals(url)) {
                if (headers != null && !headers.isEmpty()) entry.getValue().headers.putAll(headers);
                return proxyUrl(entry.getKey());
            }
        }
        String token = Long.toHexString(remoteSeq.incrementAndGet())
                + "_" + Integer.toHexString(url.hashCode());
        remoteEntries.put(token, new RemoteEntry(url, headers));
        return proxyUrl(token);
    }

    public void unregisterRemote(String url) {
        if (url == null || url.isEmpty()) return;
        remoteEntries.entrySet().removeIf(entry -> entry.getValue().url.equals(url));
    }

    private String proxyUrl(String token) {
        return "http://127.0.0.1:" + start() + "/remote/" + token;
    }

    // ---- 请求处理 ----

    private void handle(Socket socket) {
        try {
            socket.setSoTimeout(60_000);
            String requestLine = readLine(socket.getInputStream());
            if (requestLine == null) return;
            boolean headOnly = requestLine.startsWith("HEAD ");
            if (!headOnly && !requestLine.startsWith("GET ")) return;
            String path = requestLine.split(" ")[1];
            // 请求头里只关心 Range。
            String range = null;
            String line;
            while ((line = readLine(socket.getInputStream())) != null && !line.isEmpty()) {
                if (line.toLowerCase().startsWith("range:")) {
                    range = line.substring(6).trim();
                }
            }

            String cleanPath = path;
            int query = cleanPath.indexOf('?');
            if (query >= 0) cleanPath = cleanPath.substring(0, query);
            if (cleanPath.startsWith("/remote/")) {
                serveRemote(socket, cleanPath.substring("/remote/".length()), range, headOnly);
                return;
            }

            String ref = refFromPath(path);
            if (ref == null) {
                respond(socket, 404, "text/plain", "not found".getBytes(StandardCharsets.UTF_8), null, null);
                return;
            }

            // ref 可能被 URL 编码（文件名里的中文、空格）。
            ref = URLDecoder.decode(ref, "UTF-8");

            if (ref.startsWith("m_")) {
                serveMediaStore(socket, ref.substring(2), range);
            } else if (ref.startsWith("f_")) {
                serveFile(socket, new File(mediaDir, ref.substring(2)), range);
            } else {
                respond(socket, 404, "text/plain", "bad ref".getBytes(StandardCharsets.UTF_8), null, null);
            }
        } catch (Exception e) {
            Log.w(TAG, "handle failed: " + e);
        } finally {
            try {
                socket.close();
            } catch (Exception ignored) { }
        }
    }

    private static String refFromPath(String path) {
        // GET /media/<ref>?x=1
        int q = path.indexOf('?');
        if (q >= 0) path = path.substring(0, q);
        if (!path.startsWith("/media/")) return null;
        return path.substring("/media/".length());
    }

    /** 远端直链代理：转发 Range / 类型 / 长度，并补上 CORS，让 WebAudio 能取到采样。 */
    private void serveRemote(Socket socket, String token, String range, boolean headOnly) throws Exception {
        RemoteEntry entry = remoteEntries.get(token);
        if (entry == null) {
            respond(socket, 404, "text/plain", "unknown remote".getBytes(StandardCharsets.UTF_8), null, null);
            return;
        }
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(entry.url).openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(12_000);
            conn.setReadTimeout(30_000);
            conn.setRequestMethod(headOnly ? "HEAD" : "GET");
            conn.setRequestProperty("User-Agent",
                    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Mobile Safari/537.36");
            conn.setRequestProperty("Accept", "*/*");
            if (range != null && !range.isEmpty()) conn.setRequestProperty("Range", range);
            for (Map.Entry<String, String> header : entry.headers.entrySet()) {
                conn.setRequestProperty(header.getKey(), header.getValue());
            }
            int status = conn.getResponseCode();
            if (status >= 400) {
                respond(socket, 502, "text/plain",
                        ("upstream " + status).getBytes(StandardCharsets.UTF_8), null, null);
                return;
            }
            String mime = conn.getContentType();
            if (mime == null) mime = "audio/mpeg";
            long length = conn.getContentLengthLong();
            String contentRange = conn.getHeaderField("Content-Range");

            StringBuilder headers = new StringBuilder();
            headers.append("HTTP/1.1 ").append(status)
                    .append(status == 206 ? " Partial Content\r\n" : " OK\r\n");
            headers.append("Content-Type: ").append(mime).append("\r\n");
            headers.append("Accept-Ranges: bytes\r\n");
            headers.append("Access-Control-Allow-Origin: *\r\n");
            headers.append("Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n");
            headers.append("Cache-Control: no-cache\r\n");
            if (contentRange != null) headers.append("Content-Range: ").append(contentRange).append("\r\n");
            if (length >= 0) headers.append("Content-Length: ").append(length).append("\r\n");
            headers.append("Connection: close\r\n\r\n");
            socket.getOutputStream().write(headers.toString().getBytes(StandardCharsets.UTF_8));
            socket.getOutputStream().flush();

            if (headOnly) return;
            try (InputStream in = conn.getInputStream()) {
                byte[] buffer = new byte[32 * 1024];
                int read;
                OutputStream out = socket.getOutputStream();
                while ((read = in.read(buffer)) >= 0) {
                    out.write(buffer, 0, read);
                }
                out.flush();
            }
        } catch (Exception e) {
            Log.w(TAG, "remote proxy failed: " + e);
            try {
                respond(socket, 502, "text/plain", "remote failed".getBytes(StandardCharsets.UTF_8), null, null);
            } catch (Exception ignored) { }
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void serveMediaStore(Socket socket, String idPart, String range) throws Exception {
        long id;
        try {
            id = Long.parseLong(idPart);
        } catch (NumberFormatException e) {
            respond(socket, 404, "text/plain", "bad id".getBytes(StandardCharsets.UTF_8), null, null);
            return;
        }
        Uri uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id);
        long total = queryMediaSize(uri);
        try (InputStream in = MainActivity.getInstance().getContentResolver().openInputStream(uri)) {
            if (in == null) {
                respond(socket, 404, "text/plain", "gone".getBytes(StandardCharsets.UTF_8), null, null);
                return;
            }
            String mime = resolveMime("m_" + idPart, () -> {
                Cursor c = MainActivity.getInstance().getContentResolver().query(
                        uri, new String[]{MediaStore.Audio.Media.MIME_TYPE}, null, null, null);
                String value = c != null && c.moveToFirst() ? c.getString(0) : null;
                if (c != null) c.close();
                return value;
            });
            streamWithRange(socket, in, total, range, mime);
        }
    }

    /** MediaStore 原文件的字节数；拿不到就返回 -1（按不定长流处理）。 */
    private long queryMediaSize(Uri uri) {
        try (Cursor c = MainActivity.getInstance().getContentResolver().query(
                uri, new String[]{MediaStore.Audio.Media.SIZE, android.provider.OpenableColumns.SIZE},
                null, null, null)) {
            if (c != null && c.moveToFirst()) {
                for (int i = 0; i < c.getColumnCount(); i++) {
                    if (!c.isNull(i)) return c.getLong(i);
                }
            }
        } catch (Exception ignored) { }
        return -1;
    }

    private void serveFile(Socket socket, File file, String range) throws Exception {
        if (!file.exists() || !file.isFile()) {
            respond(socket, 404, "text/plain", "gone".getBytes(StandardCharsets.UTF_8), null, null);
            return;
        }
        String mime = resolveMime("f_" + file.getName(), () -> {
            String ext = "";
            String name = file.getName();
            int dot = name.lastIndexOf('.');
            if (dot >= 0) ext = name.substring(dot + 1).toLowerCase();
            String mapped = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            return mapped != null ? mapped : "application/octet-stream";
        });
        try (InputStream in = new FileInputStream(file)) {
            streamWithRange(socket, in, file.length(), range, mime);
        }
    }

    /** Range 解析后按区间回流；end 无穷（bytes=123-）读到尾。total = -1 表示长度未知。 */
    private void streamWithRange(Socket socket, InputStream in, long total, String range, String mime) throws Exception {
        long start = 0;
        long end = total > 0 ? total - 1 : -1;
        boolean partial = false;
        if (range != null && range.startsWith("bytes=")) {
            String[] spec = range.substring(6).split("-", 2);
            try {
                start = Long.parseLong(spec[0].trim());
                if (spec.length > 1 && !spec[1].trim().isEmpty()) end = Long.parseLong(spec[1].trim());
                if (total > 0 && end >= total) end = total - 1;
                partial = true;
            } catch (NumberFormatException ignored) { }
        }
        long skip = start;
        while (skip > 0) {
            long skipped = in.skip(skip);
            if (skipped <= 0) break;
            skip -= skipped;
        }
        long length = total > 0 ? end - start + 1 : -1;

        StringBuilder headers = new StringBuilder();
        headers.append("HTTP/1.1 ").append(partial ? "206 Partial Content" : "200 OK").append("\r\n");
        headers.append("Content-Type: ").append(mime).append("\r\n");
        headers.append("Accept-Ranges: bytes\r\n");
        headers.append("Access-Control-Allow-Origin: *\r\n");
        headers.append("Cache-Control: no-cache\r\n");
        if (partial) {
            headers.append("Content-Range: bytes ").append(start).append('-')
                    .append(end >= 0 ? end : "").append(total > 0 ? "/" + total : "/*").append("\r\n");
        }
        if (length >= 0) headers.append("Content-Length: ").append(length).append("\r\n");
        // 长度未知（例如某些 MediaStore provider）不带 Content-Length，用连接关闭界定响应体。
        else headers.append("Connection: close\r\n");
        headers.append("\r\n");
        socket.getOutputStream().write(headers.toString().getBytes(StandardCharsets.UTF_8));
        socket.getOutputStream().flush();

        byte[] buffer = new byte[16 * 1024];
        long remaining = length;
        OutputStream out = socket.getOutputStream();
        while (remaining != 0) {
            int read = in.read(buffer, 0, remaining < 0 ? buffer.length : (int) Math.min(buffer.length, remaining));
            if (read < 0) break;
            out.write(buffer, 0, read);
            if (remaining > 0) remaining -= read;
        }
        out.flush();
    }

    private void respond(Socket socket, int status, String mime, byte[] body, String extraHeaders, String rangeIgnored) throws Exception {
        String head = "HTTP/1.1 " + status + " -\r\n"
                + "Content-Type: " + mime + "\r\n"
                + "Access-Control-Allow-Origin: *\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + (extraHeaders == null ? "" : extraHeaders)
                + "\r\n";
        socket.getOutputStream().write(head.getBytes(StandardCharsets.UTF_8));
        socket.getOutputStream().write(body);
        socket.getOutputStream().flush();
    }

    private static String readLine(InputStream in) throws Exception {
        StringBuilder sb = new StringBuilder();
        int c;
        while ((c = in.read()) != -1) {
            if (c == '\n') break;
            if (c != '\r') sb.append((char) c);
            if (sb.length() > 8192) break;
        }
        return sb.length() == 0 && c == -1 ? null : sb.toString();
    }

    /** mime 解析带一层缓存（文件名 -> mime）。 */
    private final java.util.Map<String, String> mimeCache = new java.util.concurrent.ConcurrentHashMap<>();

    private String resolveMime(String key, java.util.function.Supplier<String> resolver) {
        return mimeCache.computeIfAbsent(key, k -> {
            try {
                String value = resolver.get();
                return value != null ? value : "audio/*";
            } catch (Exception e) {
                return "audio/*";
            }
        });
    }

    // ---- 导入：复制挑选的文件进私有目录 ----

    /** 挑选回包里的单轨。 */
    public static class ImportedTrack {
        public final String ref;
        public final String fileName;
        public final long fileSize;
        public final long durationMs;
        public final String mimeType;
        public ImportedTrack(String ref, String fileName, long fileSize, long durationMs, String mimeType) {
            this.ref = ref;
            this.fileName = fileName;
            this.fileSize = fileSize;
            this.durationMs = durationMs;
            this.mimeType = mimeType;
        }
    }

    private static boolean isAudioFileName(String name) {
        if (name == null) return false;
        int dot = name.lastIndexOf('.');
        if (dot < 0) return false;
        return AUDIO_EXTENSIONS.contains(name.substring(dot + 1).toLowerCase());
    }

    /** 把一个打开的输入流存成私有副本，返回轨迹描述。 */
    public ImportedTrack materialize(InputStream in, String displayName) throws Exception {
        String safe = displayName.replaceAll("[/\\\u0000]", "_");
        File target = new File(mediaDir, safe);
        // 同名覆盖：同一文件重复导入不复制两份。
        long size;
        try (OutputStream out = new FileOutputStream(target)) {
            byte[] buffer = new byte[32 * 1024];
            int read;
            while ((read = in.read(buffer)) >= 0) out.write(buffer, 0, read);
            size = target.length();
        }
        long duration = 0;
        String mime = "audio/*";
        try {
            android.media.MediaMetadataRetriever retriever = new android.media.MediaMetadataRetriever();
            retriever.setDataSource(target.getAbsolutePath());
            String d = retriever.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION);
            String m = retriever.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_MIMETYPE);
            if (d != null) duration = (long) Double.parseDouble(d);
            if (m != null) mime = m;
            retriever.release();
        } catch (Exception ignored) { }
        return new ImportedTrack("f_" + safe, safe, size, duration, mime);
    }

    /** 私有副本清单（重启后重建用不到——文件名即 ref，网页侧按需列）。 */
    public JSONArray listImportedFiles() throws JSONException {
        JSONArray arr = new JSONArray();
        File[] files = mediaDir.listFiles();
        if (files != null) {
            for (File f : files) {
                arr.put(new JSONObject()
                        .put("ref", "f_" + f.getName())
                        .put("fileName", f.getName())
                        .put("fileSize", f.length()));
            }
        }
        return arr;
    }

    public boolean deleteImported(String ref) {
        if (!ref.startsWith("f_")) return false;
        return new File(mediaDir, ref.substring(2)).delete();
    }

    /** 把一个 ref（MediaStore 或私有）复制成私有副本，返回新 ref；失败 null。 */
    public String copyToPrivate(String ref) {
        try {
            InputStream in;
            String name;
            if (ref.startsWith("m_")) {
                Uri uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                        Long.parseLong(ref.substring(2)));
                in = MainActivity.getInstance().getContentResolver().openInputStream(uri);
                name = queryDisplayName(Long.parseLong(ref.substring(2)));
            } else if (ref.startsWith("f_")) {
                File src = new File(mediaDir, ref.substring(2));
                in = new FileInputStream(src);
                name = src.getName();
            } else {
                return null;
            }
            if (in == null) return null;
            ImportedTrack track = materialize(in, name);
            return track.ref;
        } catch (Exception e) {
            Log.w(TAG, "copyToPrivate failed: " + e);
            return null;
        }
    }

    private static String queryDisplayName(long id) {
        Cursor c = MainActivity.getInstance().getContentResolver().query(
                ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id),
                new String[]{MediaStore.Audio.Media.DISPLAY_NAME}, null, null, null);
        String name = c != null && c.moveToFirst() ? c.getString(0) : ("track-" + id + ".audio");
        if (c != null) c.close();
        return name != null ? name : ("track-" + id + ".audio");
    }
}
