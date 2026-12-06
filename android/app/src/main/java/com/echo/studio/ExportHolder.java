package com.echo.studio;

/**
 * 导出对话框的交接区。
 *
 * 系统「保存到…」是异步的：先 startActivityForResult，用户选完位置
 * 才拿到 Uri。待写入的内容先放这里，由 MainActivity 在回调里取走。
 * 只存一份，同一时间只能有一次导出在跑。
 */
final class ExportHolder {
    static String pendingName = "untitled.md";
    static String pendingContent = "";

    private ExportHolder() {}
}
