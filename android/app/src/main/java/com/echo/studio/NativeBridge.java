package com.echo.studio;

import android.app.Activity;
import android.util.Log;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 页面与原生之间的桥。
 *
 * 【为什么需要它】
 * WebView 加载的是 file:///android_asset/www/index.html，它去 fetch
 * http://192.168.x.x:4318 会被当成跨域请求挡掉。由 Java 代发就没有这层限制。
 * 同一个桥还负责离线稿件的读写和 GitHub API 调用。
 *
 * 【线程模型】
 * JS 调用是同步等结果的，所以网络与文件操作放到单线程池里，
 * 结果通过 WebView 的 post 回调送回去。一次只跑一个请求，
 * 免得手机端同时开十几个连接。
 *
 * 【凭据】
 * GitHub token 只写进 SharedPreferences（应用私有目录），
 * 从不进入 assets，也不上传任何地方。
 */
public class NativeBridge {

    private static final String TAG = "StudioBridge";
    private static final String PREFS = "studio_prefs";

    private final Activity activity;
    private final ExecutorService pool = Executors.newSingleThreadExecutor();

    NativeBridge(Activity activity) {
        this.activity = activity;
    }

    /* ── HTTP 代理 ─────────────────────────────────────── */

    /**
     * 代发一次 HTTP 请求，同步返回结果给 JS。
     *
     * 参数用 JSON 字符串传（避免 Android 对多参数 JS 接口的重载限制），
     * 返回也是 JSON：{ ok, status, body, error }
     *
     * 只用于几秒内能回来的请求（列表、读文件、保存）。
     * 构建与发布要跑好几分钟，必须走 httpRequestAsync ——
     * 同步版本会把 WebView 的 JS 线程整个占住，界面变成死的。
     */
    @JavascriptInterface
    public String httpRequest(String requestJson) {
        return performRequest(requestJson);
    }

    /**
     * 异步代发：立刻返回，结果通过 window.studioHttpDone(id, result) 送回。
     *
     * 【为什么要异步】
     * JS 桥是同步调用的：Java 不返回，页面的 JS 线程就一直停在那里，
     * 滚动、按钮、Toast 全部冻结。而 npm run build 要 8—12 分钟，
     * 手机端不可能干等着。这里丢进线程池，页面照常用。
     */
    @JavascriptInterface
    public void httpRequestAsync(String requestJson, String callbackId) {
        pool.execute(() -> {
            String result = performRequest(requestJson);
            if (activity instanceof MainActivity) {
                ((MainActivity) activity).evalJs(
                    "window.studioHttpDone(" + JSONObject.quote(callbackId) + "," + JSONObject.quote(result) + ")");
            }
        });
    }

    /** 同步/异步共用的实际请求 */
    private String performRequest(String requestJson) {
        try {
            JSONObject req = new JSONObject(requestJson);
            String url = req.getString("url");
            String method = req.optString("method", "GET");
            String body = req.optString("body", "");
            int readTimeout = req.optInt("timeoutMs", 120000);
            JSONObject headers = req.optJSONObject("headers");

            HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod(method);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(readTimeout);
            conn.setRequestProperty("Accept", "application/json");
            if (headers != null) {
                Iterator<String> keys = headers.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    conn.setRequestProperty(k, headers.getString(k));
                }
            }
            if (!body.isEmpty()) {
                conn.setDoOutput(true);
                byte[] payload = body.getBytes(StandardCharsets.UTF_8);
                conn.setFixedLengthStreamingMode(payload.length);
                try (OutputStream out = conn.getOutputStream()) {
                    out.write(payload);
                }
            }

            int status = conn.getResponseCode();
            InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String text = stream == null ? "" : readAll(stream);
            conn.disconnect();

            JSONObject result = new JSONObject();
            result.put("ok", status >= 200 && status < 300);
            result.put("status", status);
            result.put("body", text);
            return result.toString();
        } catch (Exception e) {
            Log.w(TAG, "httpRequest 失败", e);
            try {
                JSONObject err = new JSONObject();
                err.put("ok", false);
                err.put("status", 0);
                err.put("error", String.valueOf(e.getMessage()));
                return err.toString();
            } catch (Exception ignored) {
                return "{\"ok\":false,\"status\":0,\"error\":\"unknown\"}";
            }
        }
    }

    private static String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] chunk = new byte[8192];
        int n;
        while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
        in.close();
        return new String(buf.toByteArray(), StandardCharsets.UTF_8);
    }

    /* ── 凭据（只存本机）──────────────────────────────── */

    /**
     * 存 GitHub token。SharedPreferences 在 /data/data/<包名>/shared_prefs，
     * 其他应用读不到，也不会被备份（manifest 里 allowBackup=false）。
     */
    @JavascriptInterface
    public void setToken(String token) {
        activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
            .edit().putString("gh_token", token == null ? "" : token).apply();
    }

    @JavascriptInterface
    public String getToken() {
        return activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
            .getString("gh_token", "");
    }

    @JavascriptInterface
    public void clearToken() {
        activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
            .edit().remove("gh_token").apply();
    }

    /** OAuth App 的 client_id 也存本机：只需填一次 */
    @JavascriptInterface
    public void setClientId(String id) {
        activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
            .edit().putString("gh_client_id", id == null ? "" : id).apply();
    }

    @JavascriptInterface
    public String getClientId() {
        return activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
            .getString("gh_client_id", "");
    }

    /** 上次连接的电脑 Studio 地址，省得每次重输 */
    @JavascriptInterface
    public void setRemoteUrl(String url) {
        activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
            .edit().putString("remote_url", url == null ? "" : url).apply();
    }

    @JavascriptInterface
    public String getRemoteUrl() {
        return activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
            .getString("remote_url", "");
    }

    /**
     * 电脑 Studio 的局域网令牌。
     *
     * 电脑端开着 STUDIO_LAN=1 时会在终端打印一串令牌，填一次存在这里。
     * 它不是 GitHub 令牌，只在局域网里用；电脑重启 Studio 会换新的。
     */
    @JavascriptInterface
    public void setLanToken(String token) {
        activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
            .edit().putString("lan_token", token == null ? "" : token).apply();
    }

    @JavascriptInterface
    public String getLanToken() {
        return activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
            .getString("lan_token", "");
    }

    /* ── 离线稿件：存在应用私有目录 ──────────────────── */

    private File draftDir() {
        File dir = new File(activity.getFilesDir(), "drafts");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    /** 列出离线稿件：[{path, mtime, size}] */
    @JavascriptInterface
    public String listDrafts() {
        try {
            File[] files = draftDir().listFiles();
            StringBuilder sb = new StringBuilder("[");
            if (files != null) {
                boolean first = true;
                for (File f : files) {
                    if (!f.isFile()) continue;
                    if (!first) sb.append(',');
                    first = false;
                    sb.append("{\"path\":").append(JSONObject.quote(f.getName()))
                      .append(",\"mtime\":").append(f.lastModified())
                      .append(",\"size\":").append(f.length()).append('}');
                }
            }
            sb.append(']');
            return sb.toString();
        } catch (Exception e) {
            Log.w(TAG, "listDrafts 失败", e);
            return "[]";
        }
    }

    /** 读一篇离线稿件；不存在返回空串 */
    @JavascriptInterface
    public String readDraft(String name) {
        File f = new File(draftDir(), sanitize(name));
        if (!f.isFile()) return "";
        try (FileInputStream in = new FileInputStream(f)) {
            return readAll(in);
        } catch (Exception e) {
            Log.w(TAG, "readDraft 失败", e);
            return "";
        }
    }

    /** 写一篇离线稿件，返回是否成功 */
    @JavascriptInterface
    public boolean writeDraft(String name, String content) {
        File f = new File(draftDir(), sanitize(name));
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(content.getBytes(StandardCharsets.UTF_8));
            return true;
        } catch (Exception e) {
            Log.w(TAG, "writeDraft 失败", e);
            return false;
        }
    }

    @JavascriptInterface
    public boolean deleteDraft(String name) {
        File f = new File(draftDir(), sanitize(name));
        return f.isFile() && f.delete();
    }

    /**
     * 把一份稿件交给系统的「保存到…」对话框。
     * 用 SAF，不需要 WRITE_EXTERNAL_STORAGE 权限。
     *
     * 先把内容放进 ExportHolder，再由 MainActivity 启动对话框；
     * 系统返回 Uri 之后才真正写入（见 MainActivity.onActivityResult）。
     */
    @JavascriptInterface
    public void exportDraft(String name, String content) {
        ExportHolder.pendingName = sanitize(name);
        ExportHolder.pendingContent = content == null ? "" : content;
        activity.runOnUiThread(() -> ((MainActivity) activity).startExport());
    }

    /** 只留文件名，挡掉 ../ 和路径分隔符 */
    private static String sanitize(String name) {
        String base = name == null ? "" : name;
        int slash = Math.max(base.lastIndexOf('/'), base.lastIndexOf('\\'));
        if (slash >= 0) base = base.substring(slash + 1);
        base = base.replace("..", "");
        if (base.isEmpty()) base = "untitled.md";
        return base;
    }

    /** 离线模式的纯文本预览：把 markdown 原样返回，前端自己渲染 */
    @JavascriptInterface
    public String platformInfo() {
        JSONObject info = new JSONObject();
        try {
            info.put("platform", "android");
            info.put("sdk", android.os.Build.VERSION.SDK_INT);
            info.put("model", android.os.Build.MODEL);
            info.put("version", BuildConfigVersion.NAME);
        } catch (Exception ignored) {
        }
        return info.toString();
    }

    /** 单线程池：前端一次只发一个请求，避免手机端并发连接过多 */
    void runAsync(Runnable task) {
        pool.execute(task);
    }
}
