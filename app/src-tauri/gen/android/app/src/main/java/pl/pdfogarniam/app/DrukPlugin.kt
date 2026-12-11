package pl.pdfogarniam.app

import android.app.Activity
import android.content.Context
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream

@InvokeArg
class DrukujArgs {
  lateinit var sciezka: String
  var nazwa: String = "dokument.pdf"
  var dpi: Int = 600
}

/**
 * Drukowanie przez system Androida. WebView nie obsługuje `window.print()` (wbudowany druk
 * przeglądarki PDF zawieszał aplikację), więc gotowy PDF trafia do `PrintManager`: drukarkę
 * (Mopria, sterownik producenta) albo „Zapisz jako PDF” wybiera się w oknie systemu.
 * Rozdzielczość 600/1200 dpi idzie jako wskazówka dla usługi drukowania; drukarka bez 1200 dpi
 * użyje swojej najwyższej.
 */
@TauriPlugin
class DrukPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun drukuj(invoke: Invoke) {
    val args = invoke.parseArgs(DrukujArgs::class.java)
    val plik = File(args.sciezka)
    if (!plik.isFile) {
      invoke.reject("Brak pliku do druku.")
      return
    }
    val nazwa = args.nazwa.ifBlank { "dokument.pdf" }
    val dpi = if (args.dpi >= 1200) 1200 else 600
    activity.runOnUiThread {
      try {
        val menedzer = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
        val atrybuty = PrintAttributes.Builder()
          .setResolution(PrintAttributes.Resolution("pdfogarniam-$dpi", "$dpi dpi", dpi, dpi))
          .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
          .build()
        menedzer.print(nazwa, AdapterPliku(plik, nazwa), atrybuty)
        invoke.resolve(JSObject())
      } catch (e: Exception) {
        invoke.reject("Nie udało się otworzyć drukowania: ${e.message}")
      }
    }
  }
}

/** Przekazuje gotowy plik PDF usłudze drukowania, bez ponownego składania stron. */
private class AdapterPliku(private val plik: File, private val nazwa: String) : PrintDocumentAdapter() {
  override fun onLayout(
    stare: PrintAttributes?,
    nowe: PrintAttributes,
    anuluj: CancellationSignal?,
    wynik: LayoutResultCallback,
    dodatki: Bundle?,
  ) {
    if (anuluj?.isCanceled == true) {
      wynik.onLayoutCancelled()
      return
    }
    val info = PrintDocumentInfo.Builder(nazwa)
      .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
      .build()
    wynik.onLayoutFinished(info, stare != nowe)
  }

  override fun onWrite(
    strony: Array<out PageRange>,
    cel: ParcelFileDescriptor,
    anuluj: CancellationSignal?,
    wynik: WriteResultCallback,
  ) {
    try {
      FileInputStream(plik).use { wej ->
        FileOutputStream(cel.fileDescriptor).use { wyj -> wej.copyTo(wyj) }
      }
      if (anuluj?.isCanceled == true) {
        wynik.onWriteCancelled()
      } else {
        wynik.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
      }
    } catch (e: Exception) {
      wynik.onWriteFailed(e.message)
    }
  }
}
