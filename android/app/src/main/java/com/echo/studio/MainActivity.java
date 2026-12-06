package com.echo.studio;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.KeyEvent;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Studio 手机版的主界面。
 *
 * 【它做的事】
 * 一个全屏 WebView，加载 assets/www/index.html —— 那是一个适配手机的
 * 编辑器前端，两种模式：
 *
 *   远程模式：连接电脑上的 Studio（http://192.168.x.x:4318）。
 *             所有读写、构建、发布都在电脑上跑，手机只当触屏前端。
 *   离线模式：App 自己内置了文章与页面（打包进 assets/content），
 *             改动存手机内部目录，可导出成 md / zip 带回电脑。
 *
 * 【为什么不用 Gradle】
 * 本机没有 Android Studio，也没有 dl.google.com 的访问权。
 * AGP 拉不下来，所以这里用 SDK 命令行工具（aapt2 + javac + d8 + apksigner）
 * 直接构建，构建脚本在 android/build-apk.mjs。代价是不能用 AndroidX，
 * 所以这个 App 只依赖 framework 自带的类，不引入任何第三方库。
 */
public class MainActivity extends Activity {

    private static final String TAG = "Studio";
    private static final String START_URL = "file:///android_asset/www/index.html";

    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);       // 离线稿件的索引存在 localStorage
        settings.setTextZoom(100);                 // 不跟随系统字号，编辑器要稳定行高
        settings.setAllowFileAccess(true);         // 离线模式要读 assets/content
        settings.setAllowContentAccess(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(true);

        // 让 JS 里的 console.log 进 logcat，方便排查
        WebView.setWebContentsDebuggingEnabled(true);

        // 站内 file:// 内的跳转自己处理；外链一律交给系统浏览器，
        // 不在 App 里开一个没有地址栏的窗口
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if ("file".equals(scheme)) return false;
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception e) {
                        Log.w(TAG, "打不开外链: " + uri, e);
                    }
                    return true;
                }
                return true;
            }
        });

        // JS 桥：远程请求走原生，绕开 WebView 的 CORS 限制。
        // 局域网 http://192.168.x.x:4318 在 WebView 里直接 fetch 会因
        // file:// 源被判为跨域；由 Java 代发就没有这层限制。
        webView.addJavascriptInterface(new NativeBridge(this), "StudioNative");

        webView.loadUrl(START_URL);
    }

    /** 系统返回键：先让页面处理（关抽屉 / 退面板），页面不处理再退出 App */
    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && webView != null) {
            webView.evaluateJavascript(
                "(function(){try{return window.studioHandleBack&&window.studioHandleBack()?'1':'0'}catch(e){return '0'}})()",
                value -> {
                    if (!"\"1\"".equals(value)) {
                        if (webView.canGoBack()) webView.goBack();
                        else finish();
                    }
                });
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    /**
     * 在页面里执行一段 JS。给 NativeBridge 回送异步结果用。
     * 必须回到 UI 线程：WebView 的方法都不是线程安全的。
     */
    void evalJs(String script) {
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript(script, null);
        });
    }

    /* ── 导出到系统文件 ───────────────────────────────── */

    private static final int REQ_EXPORT = 1001;

    /** 由 NativeBridge.exportDraft 在 UI 线程上调用 */
    void startExport() {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("text/markdown");
        intent.putExtra(Intent.EXTRA_TITLE, ExportHolder.pendingName);
        try {
            startActivityForResult(intent, REQ_EXPORT);
        } catch (Exception e) {
            Log.w(TAG, "打不开保存对话框", e);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_EXPORT) return;
        if (resultCode != RESULT_OK || data == null || data.getData() == null) {
            // 用户取消了：清掉待写内容，免得下次导出写进上一份
            ExportHolder.pendingContent = "";
            return;
        }
        Uri target = data.getData();
        String content = ExportHolder.pendingContent;
        ExportHolder.pendingContent = "";
        try (OutputStream out = getContentResolver().openOutputStream(target, "wt")) {
            if (out != null) {
                out.write(content.getBytes(StandardCharsets.UTF_8));
                Log.i(TAG, "已导出到 " + target);
            }
        } catch (Exception e) {
            Log.w(TAG, "导出失败", e);
        }
    }
}
