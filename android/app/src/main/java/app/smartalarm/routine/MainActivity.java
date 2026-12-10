package app.smartalarm.routine;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.util.Locale;

public class MainActivity extends BridgeActivity implements TextToSpeech.OnInitListener {
    private TextToSpeech nativeTts;
    private boolean ttsReady = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        nativeTts = new TextToSpeech(this, this);

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            webView.addJavascriptInterface(new AndroidTtsBridge(), "AndroidNativeTts");
        }
    }

    @Override
    public void onInit(int status) {
        if (status == TextToSpeech.SUCCESS) {
            ttsReady = true;
            nativeTts.setLanguage(new Locale("en", "IN"));
        }
    }

    @Override
    public void onDestroy() {
        if (nativeTts != null) {
            nativeTts.stop();
            nativeTts.shutdown();
        }
        super.onDestroy();
    }

    private class AndroidTtsBridge {
        @JavascriptInterface
        public void speak(final String text, final String langTag) {
            if (!ttsReady || nativeTts == null || text == null || text.isEmpty()) {
                return;
            }
            runOnUiThread(() -> {
                if (langTag != null && !langTag.isEmpty()) {
                    Locale locale = Locale.forLanguageTag(langTag);
                    int result = nativeTts.setLanguage(locale);
                    if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                        nativeTts.setLanguage(new Locale("en", "IN"));
                    }
                }
                nativeTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "smart-alarm-tts");
            });
        }

        @JavascriptInterface
        public void stop() {
            if (nativeTts != null) {
                runOnUiThread(() -> nativeTts.stop());
            }
        }
    }
}
