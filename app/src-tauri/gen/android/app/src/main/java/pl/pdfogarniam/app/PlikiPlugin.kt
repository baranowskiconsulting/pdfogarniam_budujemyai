package pl.pdfogarniam.app

import android.app.Activity
import android.net.Uri
import android.provider.OpenableColumns
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class NazwaPlikuArgs {
  lateinit var uri: String
}

/** Sprawy plików, które na Androidzie zna tylko system (np. prawdziwa nazwa pliku z adresu content://). */
@TauriPlugin
class PlikiPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun nazwaPliku(invoke: Invoke) {
    val args = invoke.parseArgs(NazwaPlikuArgs::class.java)
    var nazwa: String? = null
    try {
      activity.contentResolver
        .query(Uri.parse(args.uri), arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
        ?.use { kursor -> if (kursor.moveToFirst()) nazwa = kursor.getString(0) }
    } catch (_: Exception) {
      // brak nazwy nie jest błędem: interfejs użyje zastępczej
    }
    val wynik = JSObject()
    wynik.put("nazwa", nazwa)
    invoke.resolve(wynik)
  }
}
