package com.yonimeir.familyshopping;

import android.Manifest;
import android.animation.ObjectAnimator;
import android.animation.PropertyValuesHolder;
import android.animation.ValueAnimator;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.AccelerateDecelerateInterpolator;
import android.widget.ImageButton;
import android.widget.TextView;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import java.util.ArrayList;

/**
 * Translucent floating voice card launched directly from the home-screen widget.
 * Captures Hebrew speech on top of the launcher via Android SpeechRecognizer,
 * then hands the transcript to MainActivity (or falls back to MainActivity
 * mic capture on devices without an active RecognitionService).
 */
public class VoiceOverlayActivity extends AppCompatActivity {

    private static final int REQ_RECORD_AUDIO = 4812;

    private SpeechRecognizer recognizer;
    private View micHalo;
    private ObjectAnimator haloAnim;
    private final View[] bars = new View[5];
    private TextView statusText;
    private TextView transcriptText;
    private TextView sendBtn;

    private String latestTranscript = "";
    private boolean listening = false;
    private boolean delivered = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        setContentView(R.layout.activity_voice_overlay);

        View backdrop = findViewById(R.id.voice_overlay_backdrop);
        View card = findViewById(R.id.voice_overlay_card);
        micHalo = findViewById(R.id.voice_mic_halo);
        ImageButton micBtn = findViewById(R.id.voice_mic_btn);
        statusText = findViewById(R.id.voice_status_text);
        transcriptText = findViewById(R.id.voice_transcript_text);
        TextView closeBtn = findViewById(R.id.voice_close_btn);
        TextView cancelBtn = findViewById(R.id.voice_cancel_btn);
        sendBtn = findViewById(R.id.voice_send_btn);

        bars[0] = findViewById(R.id.voice_bar_1);
        bars[1] = findViewById(R.id.voice_bar_2);
        bars[2] = findViewById(R.id.voice_bar_3);
        bars[3] = findViewById(R.id.voice_bar_4);
        bars[4] = findViewById(R.id.voice_bar_5);

        final int baseBottomMargin = dpToPx(24);
        ViewCompat.setOnApplyWindowInsetsListener(backdrop, (v, insets) -> {
            Insets sys = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            ViewGroup.MarginLayoutParams lp = (ViewGroup.MarginLayoutParams) card.getLayoutParams();
            lp.bottomMargin = baseBottomMargin + sys.bottom;
            card.setLayoutParams(lp);
            return insets;
        });
        ViewCompat.requestApplyInsets(backdrop);

        View.OnClickListener cancelListener = v -> cancelAndClose();
        backdrop.setOnClickListener(cancelListener);
        closeBtn.setOnClickListener(cancelListener);
        cancelBtn.setOnClickListener(cancelListener);

        card.setOnClickListener(v -> {
            // Absorb taps on the card body so they don't dismiss the overlay.
        });

        micBtn.setOnClickListener(v -> {
            if (!listening) startRecognitionOrPermission();
        });

        sendBtn.setOnClickListener(v -> {
            if (!listening) {
                startRecognitionOrPermission();
                return;
            }
            if (!latestTranscript.trim().isEmpty()) {
                deliverTranscriptAndFinish(latestTranscript.trim());
            } else {
                stopListeningGracefully();
            }
        });

        startHaloPulse();
        startRecognitionOrPermission();
    }

    private int dpToPx(int dp) {
        return Math.round(dp * getResources().getDisplayMetrics().density);
    }

    private void startHaloPulse() {
        if (micHalo == null) return;
        haloAnim = ObjectAnimator.ofPropertyValuesHolder(
            micHalo,
            PropertyValuesHolder.ofFloat(View.SCALE_X, 0.92f, 1.18f),
            PropertyValuesHolder.ofFloat(View.SCALE_Y, 0.92f, 1.18f),
            PropertyValuesHolder.ofFloat(View.ALPHA, 0.85f, 0.35f)
        );
        haloAnim.setDuration(900);
        haloAnim.setRepeatCount(ValueAnimator.INFINITE);
        haloAnim.setRepeatMode(ValueAnimator.REVERSE);
        haloAnim.setInterpolator(new AccelerateDecelerateInterpolator());
        haloAnim.start();
    }

    private void setBarsIdle() {
        for (View bar : bars) {
            if (bar != null) bar.setScaleY(0.32f);
        }
    }

    private void updateBarsRms(float rmsdB) {
        float norm = Math.max(0.25f, Math.min(1.4f, 0.25f + (rmsdB + 2f) / 10f));
        float[] weights = { 0.65f, 0.9f, 1.0f, 0.85f, 0.6f };
        for (int i = 0; i < bars.length; i++) {
            if (bars[i] != null) {
                float val = Math.max(0.25f, Math.min(1.4f, norm * weights[i]));
                bars[i].setScaleY(val);
            }
        }
    }

    private void startRecognitionOrPermission() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED) {
            statusText.setText(R.string.voice_overlay_mic_needed);
            ActivityCompat.requestPermissions(
                this,
                new String[] { Manifest.permission.RECORD_AUDIO },
                REQ_RECORD_AUDIO
            );
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            launchMainFallbackVoice();
            return;
        }
        startRecognition();
    }

    private void startRecognition() {
        destroyRecognizer();
        latestTranscript = "";
        listening = true;
        statusText.setText(R.string.voice_overlay_listening);
        transcriptText.setText("");
        sendBtn.setText(R.string.voice_overlay_send);
        if (haloAnim != null && !haloAnim.isRunning()) haloAnim.start();

        try {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
        } catch (Exception e) {
            launchMainFallbackVoice();
            return;
        }
        if (recognizer == null) {
            launchMainFallbackVoice();
            return;
        }

        recognizer.setRecognitionListener(new RecognitionListener() {
            @Override
            public void onReadyForSpeech(Bundle params) {}

            @Override
            public void onBeginningOfSpeech() {}

            @Override
            public void onRmsChanged(float rmsdB) {
                updateBarsRms(rmsdB);
            }

            @Override
            public void onBufferReceived(byte[] buffer) {}

            @Override
            public void onEndOfSpeech() {
                setBarsIdle();
            }

            @Override
            public void onError(int error) {
                listening = false;
                setBarsIdle();
                if (!latestTranscript.trim().isEmpty()
                    && (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)) {
                    deliverTranscriptAndFinish(latestTranscript.trim());
                    return;
                }
                if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                    showRetryState();
                    return;
                }
                if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                    ActivityCompat.requestPermissions(
                        VoiceOverlayActivity.this,
                        new String[] { Manifest.permission.RECORD_AUDIO },
                        REQ_RECORD_AUDIO
                    );
                    return;
                }
                // Fatal recognizer failure (e.g. restricted OEM service on Xiaomi): seamless fallback.
                launchMainFallbackVoice();
            }

            @Override
            public void onResults(Bundle results) {
                listening = false;
                setBarsIdle();
                String text = extractFirstResult(results);
                if (text.isEmpty()) text = latestTranscript.trim();
                if (!text.isEmpty()) {
                    deliverTranscriptAndFinish(text);
                } else {
                    showRetryState();
                }
            }

            @Override
            public void onPartialResults(Bundle partialResults) {
                String text = extractFirstResult(partialResults);
                if (!text.isEmpty()) {
                    latestTranscript = text;
                    transcriptText.setText(text);
                }
            }

            @Override
            public void onEvent(int eventType, Bundle params) {}
        });

        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "he-IL");
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1800L);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L);

        try {
            recognizer.startListening(intent);
        } catch (Exception e) {
            launchMainFallbackVoice();
        }
    }

    private String extractFirstResult(Bundle bundle) {
        if (bundle == null) return "";
        ArrayList<String> matches = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null || matches.isEmpty() || matches.get(0) == null) return "";
        return matches.get(0).trim();
    }

    private void showRetryState() {
        listening = false;
        if (haloAnim != null) haloAnim.pause();
        statusText.setText(R.string.voice_overlay_no_speech);
        sendBtn.setText(R.string.voice_overlay_retry);
    }

    private void stopListeningGracefully() {
        if (recognizer != null) {
            try {
                recognizer.stopListening();
            } catch (Exception ignored) {
                showRetryState();
            }
        }
    }

    private void deliverTranscriptAndFinish(String text) {
        if (delivered) return;
        String clean = text != null ? text.trim() : "";
        if (clean.isEmpty()) {
            showRetryState();
            return;
        }
        delivered = true;
        destroyRecognizer();
        Intent open = new Intent(this, MainActivity.class);
        open.setAction("com.yonimeir.familyshopping.VOICE_TRANSCRIPT");
        open.putExtra(QuickActionsWidgetProvider.EXTRA_VOICE_TRANSCRIPT, clean);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        startActivity(open);
        finish();
        overridePendingTransition(0, 0);
    }

    private void launchMainFallbackVoice() {
        if (delivered) return;
        delivered = true;
        destroyRecognizer();
        Intent open = new Intent(this, MainActivity.class);
        open.setAction("com.yonimeir.familyshopping.QUICK_ACTION_VOICE");
        open.putExtra(QuickActionsWidgetProvider.EXTRA_QUICK_ACTION, QuickActionsWidgetProvider.ACTION_VOICE);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        startActivity(open);
        finish();
        overridePendingTransition(0, 0);
    }

    private void cancelAndClose() {
        destroyRecognizer();
        finish();
        overridePendingTransition(0, 0);
    }

    private void destroyRecognizer() {
        if (recognizer != null) {
            try {
                recognizer.cancel();
            } catch (Exception ignored) {
                /* ignore */
            }
            try {
                recognizer.destroy();
            } catch (Exception ignored) {
                /* ignore */
            }
            recognizer = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_RECORD_AUDIO) return;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            startRecognitionOrPermission();
        } else {
            cancelAndClose();
        }
    }

    @Override
    public void onBackPressed() {
        cancelAndClose();
    }

    @Override
    protected void onDestroy() {
        if (haloAnim != null) {
            haloAnim.cancel();
            haloAnim = null;
        }
        destroyRecognizer();
        super.onDestroy();
    }
}
