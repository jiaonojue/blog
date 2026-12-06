package com.echo.studio;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/**
 * 处理「用其他应用打开 .md / .txt」。
 *
 * 在文件管理器里长按一个 md 选 Studio，这里把正文读出来，
 * 传给编辑器预先填进新建稿。文件本身不会被改：读完只是拿一份文本。
 */
public class ImportActivity extends Activity {

    private static final String TAG = "StudioImport";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        String text = "";
        String name = "imported.md";
        Intent intent = getIntent();
        Uri uri = intent != null ? intent.getData() : null;
        if (uri != null) {
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                if (in != null) {
                    ByteArrayOutputStream buf = new ByteArrayOutputStream();
                    byte[] chunk = new byte[8192];
                    int n;
                    while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
                    text = new String(buf.toByteArray(), StandardCharsets.UTF_8);
                }
            } catch (Exception e) {
                Log.w(TAG, "读取失败: " + uri, e);
            }
            String last = uri.getLastPathSegment();
            if (last != null && last.contains("/")) last = last.substring(last.lastIndexOf('/') + 1);
            if (last != null && !last.isEmpty()) name = last;
        }

        WebView webView = new WebView(this);
        setContentView(webView);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        webView.setWebViewClient(new WebViewClient());
        webView.addJavascriptInterface(new NativeBridge(this), "StudioNative");
        webView.loadUrl("file:///android_asset/www/index.html");

        final String incomingName = name;
        final String incomingText = text;
        // 页面加载完再把文本递进去；用 evaluateJavascript 而不是直接拼进 URL，
        // 免得正文里的引号、换行、中文把注入搞坏
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                view.evaluateJavascript(
                    "window.studioReceiveImport && window.studioReceiveImport("
                        + jsString(incomingName) + "," + jsString(incomingText) + ")",
                    null);
            }
        });
    }

    /** 把任意文本包成合法的 JS 字符串字面量 */
    private static String jsString(String s) {
        StringBuilder sb = new StringBuilder(s.length() + 16);
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                case '\u2028': sb.append("\\u2028"); break;
                case '\u2029': sb.append("\\u2029"); break;
                default:
                    if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                    else sb.append(c);
            }
        }
        sb.append('"');
        return sb.toString();
    }
}
