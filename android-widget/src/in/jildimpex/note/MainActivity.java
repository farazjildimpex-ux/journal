package in.jildimpex.note;

import android.app.Activity;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.TextView;
import android.widget.Toast;

/** The page behind the icon: puts the widget on the Home screen and shows which Journal it opens. */
public class MainActivity extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        setContentView(R.layout.main);
        if (Build.VERSION.SDK_INT >= 23) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        getWindow().setStatusBarColor(0xFFFFFFFF);
        findViewById(R.id.pin).setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { pin(); } });
        findViewById(R.id.try1).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { startActivity(new Intent(MainActivity.this, SpeakActivity.class).putExtra(SpeakActivity.MODE, SpeakActivity.NOTE)); }
        });
        RadioGroup g = (RadioGroup) findViewById(R.id.hosts);
        String now = Journal.host(this);
        boolean any = false;
        for (int n = 0; n < Journal.HOSTS.length; n++) {
            String h = Journal.HOSTS[n];
            boolean in = Journal.appFor(this, h) != null;
            any |= in;
            RadioButton r = new RadioButton(this);
            r.setId(100 + n);
            r.setText(in ? h + "  (installed)" : h);
            r.setTextSize(17);
            r.setTextColor(0xFF13212B);
            r.setMinHeight((int) (48 * getResources().getDisplayMetrics().density));
            g.addView(r);
            if (h.equals(now)) g.check(r.getId());
        }
        ((TextView) findViewById(R.id.found)).setText(any ? "Your installed Journal app was found." : "Choose the address where you are signed in. It opens in your browser.");
        g.setOnCheckedChangeListener(new RadioGroup.OnCheckedChangeListener() {
            @Override public void onCheckedChanged(RadioGroup x, int id) { if (id >= 100) Journal.setHost(MainActivity.this, Journal.HOSTS[id - 100]); }
        });
    }

    /** Android 8 and later can offer to place the widget. The build uses an older library, so the call is looked up by name. */
    private void pin() {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(this);
            if (Boolean.TRUE.equals(AppWidgetManager.class.getMethod("isRequestPinAppWidgetSupported").invoke(m))) {
                AppWidgetManager.class.getMethod("requestPinAppWidget", ComponentName.class, Bundle.class, PendingIntent.class)
                        .invoke(m, new ComponentName(this, NoteWidget.class), null, null);
                return;
            }
        } catch (Exception e) { /* older phone */ }
        Toast.makeText(this, "Hold your Home screen, tap Widgets, then find Journal Note", Toast.LENGTH_LONG).show();
    }
}
