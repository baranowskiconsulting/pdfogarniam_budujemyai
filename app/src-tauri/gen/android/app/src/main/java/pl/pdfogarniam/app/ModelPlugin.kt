package pl.pdfogarniam.app

import android.app.Activity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.ResponseFormat
import com.google.ai.edge.litertlm.SamplerConfig
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

@InvokeArg
class PlikModeluArgs {
  lateinit var plik: String
}

@InvokeArg
class PobierzArgs {
  lateinit var plik: String
  lateinit var url: String
  var rozmiar: Long = 0
}

@InvokeArg
class ZaladujArgs {
  lateinit var plik: String
  var backend: String? = null // "gpu" | "cpu" | null = najpierw karta graficzna, potem procesor
  var maxTokenow: Int = 4096
}

@InvokeArg
class ZapytajArgs {
  lateinit var system: String
  lateinit var wiadomosc: String
  var schemat: String? = null
}

/**
 * Lokalny model językowy na telefonie (LiteRT-LM). Model pobiera się raz z Hugging Face
 * (tylko z litert-community) do prywatnego folderu aplikacji; potem działa bez internetu.
 * Treść poleceń i dokumentów nie opuszcza telefonu.
 */
@TauriPlugin
class ModelPlugin(private val activity: Activity) : Plugin(activity) {
  private val zakres = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val blokada = Mutex()

  @Volatile private var pobieranie: Job? = null
  @Volatile private var pobrano = 0L
  @Volatile private var calosc = 0L
  @Volatile private var bladPobierania: String? = null

  private var silnik: Engine? = null
  private var zaladowanyPlik: String? = null
  private var backend: String? = null

  private val katalog: File
    get() = File(activity.filesDir, "modele").apply { mkdirs() }

  /** Tylko prosta nazwa pliku: bez folderów i „..”. */
  private fun plikModelu(nazwa: String): File {
    require(Regex("^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\\.litertlm$").matches(nazwa)) { "niedozwolona nazwa modelu" }
    return File(katalog, nazwa)
  }

  @Command
  fun stan(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(PlikModeluArgs::class.java)
      val f = plikModelu(args.plik)
      val wynik = JSObject()
      wynik.put("jest", f.exists())
      wynik.put("rozmiar", if (f.exists()) f.length() else 0L)
      wynik.put("pobiera", pobieranie?.isActive == true)
      wynik.put("pobrano", pobrano)
      wynik.put("calosc", calosc)
      wynik.put("blad", bladPobierania)
      wynik.put("zaladowany", zaladowanyPlik == args.plik && silnik != null)
      wynik.put("backend", backend)
      wynik.put("wolneMiejsce", katalog.usableSpace)
      invoke.resolve(wynik)
    } catch (e: Exception) {
      invoke.reject(e.message ?: "błąd")
    }
  }

  @Command
  fun pobierz(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(PobierzArgs::class.java)
      require(args.url.startsWith("https://huggingface.co/litert-community/")) { "niedozwolony adres modelu" }
      val cel = plikModelu(args.plik)
      if (pobieranie?.isActive == true) {
        invoke.resolve(JSObject().put("ok", true))
        return
      }
      bladPobierania = null
      pobieranie = zakres.launch { pobierzDoPliku(args.url, cel, args.rozmiar) }
      invoke.resolve(JSObject().put("ok", true))
    } catch (e: Exception) {
      invoke.reject(e.message ?: "błąd")
    }
  }

  private fun CoroutineScope.pobierzDoPliku(url: String, cel: File, oczekiwany: Long) {
    val czesc = File(cel.path + ".part")
    try {
      var adres = URL(url)
      var polaczenie: HttpURLConnection
      var przekierowania = 0
      while (true) {
        polaczenie = adres.openConnection() as HttpURLConnection
        polaczenie.instanceFollowRedirects = false
        polaczenie.connectTimeout = 20_000
        polaczenie.readTimeout = 60_000
        if (czesc.exists() && czesc.length() > 0) polaczenie.setRequestProperty("Range", "bytes=${czesc.length()}-")
        val kod = polaczenie.responseCode
        if (kod in 300..399 && przekierowania < 5) {
          val dalej = polaczenie.getHeaderField("Location") ?: error("brak adresu przekierowania")
          adres = URL(adres, dalej)
          require(adres.protocol == "https") { "przekierowanie bez https" }
          polaczenie.disconnect()
          przekierowania++
          continue
        }
        if (kod != 200 && kod != 206) error("serwer odpowiedział $kod")
        if (kod == 200) czesc.delete() // serwer nie wznawia: od nowa
        break
      }
      val dopisz = czesc.exists()
      pobrano = if (dopisz) czesc.length() else 0L
      val dlugosc = polaczenie.contentLengthLong
      calosc = if (dlugosc > 0) pobrano + dlugosc else oczekiwany
      polaczenie.inputStream.use { wej ->
        FileOutputStream(czesc, dopisz).use { wyj ->
          val bufor = ByteArray(1 shl 16)
          while (isActive) {
            val n = wej.read(bufor)
            if (n < 0) break
            wyj.write(bufor, 0, n)
            pobrano += n
          }
        }
      }
      polaczenie.disconnect()
      if (!isActive) return
      if (oczekiwany > 0 && czesc.length() != oczekiwany) error("niepełny plik (${czesc.length()} z $oczekiwany B)")
      if (!czesc.renameTo(cel)) error("nie udało się zapisać pliku modelu")
    } catch (e: Exception) {
      bladPobierania = e.message ?: e.javaClass.simpleName
    }
  }

  @Command
  fun anuluj(invoke: Invoke) {
    pobieranie?.cancel()
    invoke.resolve(JSObject().put("ok", true))
  }

  @Command
  fun usun(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(PlikModeluArgs::class.java)
      pobieranie?.cancel()
      zakres.launch {
        blokada.withLock {
          if (zaladowanyPlik == args.plik) zwolnijSilnik()
          plikModelu(args.plik).delete()
          File(plikModelu(args.plik).path + ".part").delete()
          pobrano = 0
          calosc = 0
        }
        invoke.resolve(JSObject().put("ok", true))
      }
    } catch (e: Exception) {
      invoke.reject(e.message ?: "błąd")
    }
  }

  private fun zwolnijSilnik() {
    try { silnik?.close() } catch (_: Exception) {}
    silnik = null
    zaladowanyPlik = null
    backend = null
  }

  @Command
  fun zaladuj(invoke: Invoke) {
    val args = try { invoke.parseArgs(ZaladujArgs::class.java) } catch (e: Exception) { invoke.reject(e.message); return }
    zakres.launch {
      try {
        blokada.withLock {
          val f = plikModelu(args.plik)
          require(f.exists()) { "model nie jest pobrany" }
          if (silnik != null && zaladowanyPlik == args.plik && (args.backend == null || args.backend == backend)) {
            invoke.resolve(JSObject().put("backend", backend).put("sekundy", 0.0))
            return@withLock
          }
          zwolnijSilnik()
          val t0 = System.nanoTime()
          val proby = when (args.backend) {
            "cpu" -> listOf("cpu")
            "gpu" -> listOf("gpu")
            else -> listOf("gpu", "cpu")
          }
          var ostatni: Exception? = null
          for (b in proby) {
            try {
              val konfig = EngineConfig(
                modelPath = f.absolutePath,
                backend = if (b == "gpu") Backend.GPU() else Backend.CPU(),
                maxNumTokens = args.maxTokenow,
                cacheDir = activity.cacheDir.path,
              )
              val e = Engine(konfig)
              e.initialize()
              silnik = e
              backend = b
              zaladowanyPlik = args.plik
              break
            } catch (e: Exception) {
              ostatni = e
            }
          }
          if (silnik == null) throw ostatni ?: IllegalStateException("nie udało się uruchomić modelu")
          invoke.resolve(JSObject().put("backend", backend).put("sekundy", (System.nanoTime() - t0) / 1e9))
        }
      } catch (e: Exception) {
        invoke.reject(e.message ?: e.javaClass.simpleName)
      }
    }
  }

  @Command
  fun zapytaj(invoke: Invoke) {
    val args = try { invoke.parseArgs(ZapytajArgs::class.java) } catch (e: Exception) { invoke.reject(e.message); return }
    zakres.launch {
      try {
        blokada.withLock {
          val e = silnik ?: error("model nie jest załadowany")
          val t0 = System.nanoTime()
          // Nowa rozmowa na każde polecenie: bez historii poprzednich poleceń.
          val konfig = ConversationConfig(
            systemInstruction = Contents.of(args.system),
            samplerConfig = SamplerConfig(topK = 1, topP = 1.0, temperature = 0.0, seed = 1),
            enableResponseFormat = args.schemat != null,
          )
          val tekst = e.createConversation(konfig).use { rozmowa ->
            val odp = if (args.schemat != null) {
              rozmowa.sendMessage(args.wiadomosc, responseFormat = ResponseFormat.json(args.schemat!!))
            } else {
              rozmowa.sendMessage(args.wiadomosc)
            }
            odp.toString()
          }
          invoke.resolve(
            JSObject().put("tekst", tekst).put("sekundy", (System.nanoTime() - t0) / 1e9).put("backend", backend),
          )
        }
      } catch (e: Exception) {
        invoke.reject(e.message ?: e.javaClass.simpleName)
      }
    }
  }
}
