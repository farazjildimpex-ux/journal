package in.jildimpex.note;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

public class NoteWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
            v.setOnClickPendingIntent(R.id.note, tap(c, 1, SpeakActivity.NOTE));
            v.setOnClickPendingIntent(R.id.follow, tap(c, 2, SpeakActivity.FOLLOW));
            v.setOnClickPendingIntent(R.id.type, tap(c, 3, SpeakActivity.TYPE));
            m.updateAppWidget(id, v);
        }
    }

    private static PendingIntent tap(Context c, int code, String mode) {
        Intent i = new Intent(c, SpeakActivity.class).putExtra(SpeakActivity.MODE, mode).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
