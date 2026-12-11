package app.smartalarm.routine;

import android.media.AudioAttributes;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.util.Locale;
import java.util.Set;

public class MainActivity extends BridgeActivity implements TextToSpeech.OnInitListener {
    private TextToSpeech nativeTts;
    private boolean ttsReady = false;
    private String pendingText = null;
    private String pendingLang = null;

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
        if (status == TextToSpeech.SUCCESS && nativeTts != null) {
            ttsReady = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
                nativeTts.setAudioAttributes(attrs);
            }
            nativeTts.setSpeechRate(0.95f);
            nativeTts.setLanguage(new Locale("en", "IN"));
            if (pendingText != null && !pendingText.isEmpty()) {
                String textToSpeak = pendingText;
                String langToUse = pendingLang;
                pendingText = null;
                pendingLang = null;
                speakInternal(textToSpeak, langToUse);
            }
        }
    }

    private void speakInternal(final String text, final String langTag) {
        if (nativeTts == null || text == null || text.isEmpty()) {
            return;
        }
        Locale targetLocale = (langTag != null && !langTag.isEmpty())
            ? Locale.forLanguageTag(langTag)
            : new Locale("en", "IN");

        int result = nativeTts.setLanguage(targetLocale);
        if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
            targetLocale = new Locale("en", "IN");
            nativeTts.setLanguage(targetLocale);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            try {
                Set<Voice> voices = nativeTts.getVoices();
                if (voices != null) {
                    Voice best = null;
                    for (Voice v : voices) {
                        if (v.getLocale() == null) continue;
                        if (!v.getLocale().getLanguage().equalsIgnoreCase(targetLocale.getLanguage())) continue;
                        String name = v.getName() != null ? v.getName().toLowerCase(Locale.US) : "";
                        boolean isFemale = name.contains("female") || name.contains("-t-") || name.contains("network") || name.contains("en-in-x-ena") || name.contains("ta-in-x-tac");
                        if (isFemale && !v.isNetworkConnectionRequired()) {
                            best = v;
                            break;
                        }
                        if (best == null && !v.isNetworkConnectionRequired()) {
                            best = v;
                        }
                    }
                    if (best != null) {
                        nativeTts.setVoice(best);
                    }
                }
            } catch (Exception ignored) {
                // Keep default locale voice
            }
            nativeTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "smart-alarm-tts");
        } else {
            nativeTts.speak(text, TextToSpeech.QUEUE_FLUSH, null);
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
            if (text == null || text.isEmpty()) {
                return;
            }
            runOnUiThread(() -> {
                if (!ttsReady || nativeTts == null) {
                    pendingText = text;
                    pendingLang = langTag;
                    return;
                }
                speakInternal(text, langTag);
            });
        }

        @JavascriptInterface
        public void stop() {
            runOnUiThread(() -> {
                pendingText = null;
                pendingLang = null;
                if (nativeTts != null) {
                    nativeTts.stop();
                }
            });
        }
    }
}
