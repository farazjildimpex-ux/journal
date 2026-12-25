package in.jildimpex.note;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.widget.Toast;

/** Finds the installed Journal app and opens its new-note page. Holds no login and saves nothing itself. */
final class Journal {
    static final String[] HOSTS = {"jildimpex.in", "www.jildimpex.in", "journal-jildimpex.vercel.app"};

    private Journal() {}

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("s", Context.MODE_PRIVATE); }

    /** The installed Journal app for an address, or null. Chrome gives such apps a package name with "webapk" in it. */
    static String appFor(Context c, String host) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("https://" + host + "/app")).addCategory(Intent.CATEGORY_BROWSABLE);
        for (ResolveInfo r : c.getPackageManager().queryIntentActivities(i, PackageManager.MATCH_ALL)) {
            if (r.activityInfo != null && r.activityInfo.packageName.contains("webapk")) return r.activityInfo.packageName;
        }
        return null;
    }

    static String host(Context c) {
        String chosen = prefs(c).getString("host", null);
        if (chosen != null) return chosen;
        for (String h : HOSTS) if (appFor(c, h) != null) return h;
        return HOSTS[0];
    }

    static void setHost(Context c, String h) { prefs(c).edit().putString("host", h).apply(); }

    /** The words go after #, which a browser never sends to the server. */
    static void open(Context c, String title, String note, boolean follow, boolean listen) {
        String host = host(c);
        Uri u = Uri.parse("https://" + host + "/app?go=quick#t=" + Uri.encode(title == null ? "" : title) + "&n=" + Uri.encode(note == null ? "" : note)
                + "&f=" + (follow ? "1" : "0") + (listen ? "&m=1" : ""));
        Intent i = new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        String app = appFor(c, host);
        if (app != null) {
            try { c.startActivity(new Intent(i).setPackage(app)); return; } catch (ActivityNotFoundException e) { /* the browser, then */ }
        }
        try { c.startActivity(i); } catch (ActivityNotFoundException e) { Toast.makeText(c, "No browser found to open Journal", Toast.LENGTH_LONG).show(); }
    }
}
