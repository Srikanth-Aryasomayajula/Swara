package app.musike.android;

import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.content.pm.ResolveInfo;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.Set;

@CapacitorPlugin(name = "SwaraPlaylistReader")
public class SwaraPlaylistReaderPlugin extends Plugin {
    private static final Set<String> HOSTS = new HashSet<>(Arrays.asList(
        "music.amazon.com", "music.amazon.in", "music.amazon.de", "music.amazon.co.uk", "music.amazon.ca",
        "music.amazon.fr", "music.amazon.it", "music.amazon.es", "music.amazon.co.jp", "music.amazon.com.au",
        "music.amazon.com.br", "music.amazon.com.mx",
        "open.spotify.com", "music.apple.com",
        "podcasts.apple.com", "spotify.link", "www.youtube.com", "music.youtube.com", "youtu.be",
        "www.jiosaavn.com", "jiosaavn.com", "www.saavn.com", "saavn.com", "jiosaavn.app.link",
        "wynk.in", "www.wynk.in", "gaana.com", "www.gaana.com", "gaana.page.link",
        "hungama.com", "www.hungama.com", "deezer.com", "www.deezer.com", "link.deezer.com", "deezer.page.link",
        "tidal.com", "www.tidal.com", "listen.tidal.com", "qobuz.com", "www.qobuz.com", "play.qobuz.com", "open.qobuz.com",
        "soundcloud.com", "www.soundcloud.com", "on.soundcloud.com", "m.soundcloud.com",
        "pandora.com", "www.pandora.com", "audiomack.com", "www.audiomack.com", "audiomack.page.link",
        "napster.com", "www.napster.com", "app.napster.com", "play.napster.com", "bandcamp.com"
    ));
    private final Map<String, JSONObject> collected = new LinkedHashMap<>();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebView reader;
    private AlertDialog providerDialog;
    private ProgressBar readProgress;

    private static boolean https(Uri url) {
        return "https".equals(url.getScheme()) && url.getPort() == -1 && url.getUserInfo() == null &&
            url.getHost() != null;
    }

    private static boolean allowed(Uri url) {
        return https(url) && (HOSTS.contains(url.getHost()) || url.getHost().matches("[a-z0-9-]+\\.bandcamp\\.com"));
    }

    @PluginMethod
    public void openBrowser(PluginCall call) {
        Uri url = Uri.parse(call.getString("url", ""));
        if (!https(url)) {
            call.reject("Use a valid HTTPS playlist link.");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, url);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            Intent browsersOnly = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_BROWSER);
            ResolveInfo browser = getActivity().getPackageManager().resolveActivity(browsersOnly, 0);
            if (browser != null && browser.activityInfo != null && !"android".equals(browser.activityInfo.packageName)) {
                intent.setPackage(browser.activityInfo.packageName);
            } else {
                intent.setSelector(browsersOnly);
            }
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException exception) {
            call.reject("No default browser is available.");
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        String url = call.getString("url");
        String script = call.getString("script");
        if (url == null || !allowed(Uri.parse(url)) || script == null || script.length() > 20000) {
            call.reject("Use a supported public playlist share link.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (reader != null) {
                call.reject("A playlist is already being read.");
                return;
            }
            WebView web = new WebView(getActivity());
            reader = web;
            collected.clear();
            web.getSettings().setJavaScriptEnabled(true);
            web.getSettings().setDomStorageEnabled(true);
            web.getSettings().setUseWideViewPort(true);
            web.getSettings().setLoadWithOverviewMode(true);
            web.getSettings().setAllowFileAccess(false);
            web.getSettings().setAllowContentAccess(false);
            web.getSettings().setMediaPlaybackRequiresUserGesture(true);
            web.getSettings().setUserAgentString(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"
            );
            CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
            web.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
                    return request.isForMainFrame() && !allowed(request.getUrl());
                }
            });
            LinearLayout panel = new LinearLayout(getActivity());
            panel.setOrientation(LinearLayout.VERTICAL);
            readProgress = new ProgressBar(getActivity(), null, android.R.attr.progressBarStyleHorizontal);
            readProgress.setIndeterminate(true);
            readProgress.setContentDescription("Reading playlist page");
            panel.addView(readProgress);
            panel.addView(web, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
            // Amazon defers loading parts of its page when the reader is hidden or off-screen.
            providerDialog = new AlertDialog.Builder(getActivity())
                .setTitle("Reading public playlist")
                .setView(panel)
                .setNegativeButton("Cancel", (dialog, button) -> finish(call, web, null, "Playlist import cancelled."))
                .setOnCancelListener(dialog -> finish(call, web, null, "Playlist import cancelled."))
                .create();
            providerDialog.show();
            if (providerDialog.getWindow() != null) {
                providerDialog.getWindow().setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT);
            }
            web.loadUrl(url);
            handler.postDelayed(() -> poll(call, web, script, 0, 0, null), 1300);
        });
    }

    private void poll(PluginCall call, WebView web, String script, int count, int stable, JSObject previous) {
        if (reader != web) return;
        boolean deep = Boolean.TRUE.equals(call.getBoolean("deep", false));
        int limit = deep ? 68 : 34;
        if (providerDialog != null) {
            int remaining = Math.max(1, (int) Math.ceil((limit - count) * 1.2));
            providerDialog.setTitle("Reading playlist • " + collected.size() + " found • up to " + remaining + " s");
        }
        if (count >= limit) {
            complete(call, web, previous);
            return;
        }
        if (web.getUrl() == null || !allowed(Uri.parse(web.getUrl()))) {
            handler.postDelayed(() -> poll(call, web, script, count + 1, stable, previous), 1200);
            return;
        }
        web.evaluateJavascript(script, output -> {
            if (reader != web) return;
            JSObject current = previous;
            int same = stable;
            try {
                JSObject next = new JSObject(output);
                JSONArray visible = next.getJSONArray("entries");
                int prior = collected.size();
                for (int i = 0; i < visible.length() && collected.size() < 1000; i++) {
                    JSONObject entry = visible.getJSONObject(i);
                    String key = (entry.getString("title") + "\n" + entry.getString("artist")).toLowerCase(Locale.ROOT);
                    collected.putIfAbsent(key, entry);
                }
                if (!collected.isEmpty()) {
                    if (visible.length() > 0 || current == null) current = next;
                    current.put("entries", new JSONArray(collected.values()));
                    same = next.optBoolean("advanced") || collected.size() != prior ? 0 : stable + 1;
                }
            } catch (Exception ignored) { }
            if (same >= (deep ? 5 : 2)) complete(call, web, current);
            else {
                JSObject result = current;
                int nextStable = same;
                handler.postDelayed(() -> poll(call, web, script, count + 1, nextStable, result), 1200);
            }
        });
    }

    private void complete(PluginCall call, WebView web, JSObject result) {
        finish(call, web, result, "The shared page did not expose a public track list. Check the link while signed out or import an exported track list.");
    }

    private void finish(PluginCall call, WebView web, JSObject result, String failure) {
        if (reader != web) return;
        reader = null;
        collected.clear();
        AlertDialog dialog = providerDialog;
        providerDialog = null;
        readProgress = null;
        if (dialog != null) dialog.dismiss();
        web.stopLoading();
        if (web.getParent() instanceof android.view.ViewGroup) {
            ((android.view.ViewGroup) web.getParent()).removeView(web);
        }
        web.destroy();
        if (result != null) call.resolve(result);
        else call.reject(failure);
    }
}
