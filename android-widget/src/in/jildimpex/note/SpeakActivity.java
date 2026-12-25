package in.jildimpex.note;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import java.util.ArrayList;

/** Asks for the title, then the note, with the phone's own voice typing, and hands both to Journal. */
public class SpeakActivity extends Activity {
    static final String MODE = "mode", NOTE = "note", FOLLOW = "follow", TYPE = "type";
    private static final int TITLE_STEP = 1, NOTE_STEP = 2;
    private String title = "";
    private boolean follow;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        String mode = getIntent().getStringExtra(MODE);
        follow = FOLLOW.equals(mode);
        if (b != null) { title = b.getString("title", ""); return; }
        if (TYPE.equals(mode)) { finishWith("", "", false); return; }
        listen(TITLE_STEP);
    }

    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putString("title", title); }

    private void listen(int step) {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN")
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L)
                .putExtra(RecognizerIntent.EXTRA_PROMPT, getString(step == TITLE_STEP ? R.string.say_title : R.string.say_note));
        try { startActivityForResult(i, step); }
        catch (ActivityNotFoundException e) { finishWith(title, "", true); } // no voice typing on this phone: Journal's own microphone
    }

    @Override protected void onActivityResult(int step, int result, Intent data) {
        String said = "";
        if (result == RESULT_OK && data != null) {
            ArrayList<String> r = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (r != null && !r.isEmpty() && r.get(0) != null) said = r.get(0);
        }
        if (step == TITLE_STEP) {
            if (said.isEmpty()) { finish(); return; } // closed without speaking
            title = said;
            listen(NOTE_STEP);
        } else finishWith(title, said, false);
    }

    private void finishWith(String t, String n, boolean mic) { Journal.open(this, t, n, follow, mic); finish(); }
}
