package pl.pdfogarniam.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

/**
 * Rozpoznawanie mowy po polsku WYŁĄCZNIE na urządzeniu (SpeechRecognizer.createOnDeviceSpeechRecognizer).
 * Nie używamy zwykłego rozpoznawania, bo może wysyłać nagranie do chmury. Gdy telefon nie ma polskiego
 * rozpoznawania offline, zwracamy błąd zamiast przełączać się na chmurę.
 */
@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "mikrofon")])
class MowaPlugin(private val activity: Activity) : Plugin(activity) {
  private var rozpoznawanie: SpeechRecognizer? = null

  private fun intencja(): Intent =
    Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pl-PL")
      .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
      .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)

  private fun naUrzadzeniu(): Boolean =
    Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(activity)

  /** Czy jest rozpoznawanie na urządzeniu i czy ma polski (zainstalowany / do pobrania). */
  @Command
  fun stan(invoke: Invoke) {
    val wynik = JSObject()
    wynik.put("sdk", Build.VERSION.SDK_INT)
    wynik.put("naUrzadzeniu", naUrzadzeniu())
    wynik.put("mikrofon", getPermissionState("mikrofon") == PermissionState.GRANTED)
    if (!naUrzadzeniu() || Build.VERSION.SDK_INT < 33) {
      invoke.resolve(wynik)
      return
    }
    activity.runOnUiThread {
      val sr = SpeechRecognizer.createOnDeviceSpeechRecognizer(activity)
      sr.checkRecognitionSupport(intencja(), activity.mainExecutor, object : RecognitionSupportCallback {
        override fun onSupportResult(s: RecognitionSupport) {
          val pl = { l: List<String> -> l.any { it.lowercase().startsWith("pl") } }
          wynik.put("zainstalowane", JSArray.from(s.installedOnDeviceLanguages.toTypedArray()))
          wynik.put("obslugiwane", JSArray.from(s.supportedOnDeviceLanguages.toTypedArray()))
          wynik.put("oczekujace", JSArray.from(s.pendingOnDeviceLanguages.toTypedArray()))
          wynik.put("polskiZainstalowany", pl(s.installedOnDeviceLanguages))
          wynik.put("polskiDoPobrania", pl(s.supportedOnDeviceLanguages) && !pl(s.installedOnDeviceLanguages))
          sr.destroy()
          invoke.resolve(wynik)
        }

        override fun onError(kod: Int) {
          wynik.put("bladSprawdzenia", kod)
          sr.destroy()
          invoke.resolve(wynik)
        }
      })
    }
  }

  /** Prosi system o pobranie polskiego pakietu mowy offline (Android 13+). */
  @Command
  fun pobierzJezyk(invoke: Invoke) {
    if (!naUrzadzeniu() || Build.VERSION.SDK_INT < 33) {
      invoke.reject("pobieranie języka wymaga Androida 13 lub nowszego")
      return
    }
    activity.runOnUiThread {
      val sr = SpeechRecognizer.createOnDeviceSpeechRecognizer(activity)
      sr.triggerModelDownload(intencja())
      sr.destroy()
      invoke.resolve(JSObject().put("ok", true))
    }
  }

  @Command
  fun sluchaj(invoke: Invoke) {
    if (getPermissionState("mikrofon") != PermissionState.GRANTED) {
      requestPermissionForAlias("mikrofon", invoke, "poZgodzieNaMikrofon")
      return
    }
    zacznij(invoke)
  }

  @PermissionCallback
  private fun poZgodzieNaMikrofon(invoke: Invoke) {
    if (getPermissionState("mikrofon") == PermissionState.GRANTED) zacznij(invoke)
    else invoke.reject("brak zgody na mikrofon")
  }

  private fun zacznij(invoke: Invoke) {
    if (!naUrzadzeniu()) {
      invoke.reject("ten telefon nie ma rozpoznawania mowy bez internetu (wymaga Androida 12+)")
      return
    }
    activity.runOnUiThread {
      rozpoznawanie?.destroy()
      val sr = SpeechRecognizer.createOnDeviceSpeechRecognizer(activity)
      rozpoznawanie = sr
      var zakonczone = false
      sr.setRecognitionListener(object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) { trigger("mowa", JSObject().put("stan", "slucham")) }
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() { trigger("mowa", JSObject().put("stan", "przetwarzam")) }
        override fun onEvent(eventType: Int, params: Bundle?) {}

        override fun onPartialResults(wyniki: Bundle?) {
          val t = wyniki?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: return
          trigger("mowa", JSObject().put("stan", "czesciowy").put("tekst", t))
        }

        override fun onResults(wyniki: Bundle?) {
          if (zakonczone) return
          zakonczone = true
          val t = wyniki?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
          sr.destroy()
          if (rozpoznawanie === sr) rozpoznawanie = null
          invoke.resolve(JSObject().put("tekst", t))
        }

        override fun onError(kod: Int) {
          if (zakonczone) return
          zakonczone = true
          sr.destroy()
          if (rozpoznawanie === sr) rozpoznawanie = null
          invoke.reject(opisBledu(kod), kod.toString())
        }
      })
      sr.startListening(intencja())
    }
  }

  @Command
  fun zatrzymaj(invoke: Invoke) {
    activity.runOnUiThread {
      rozpoznawanie?.stopListening()
      invoke.resolve(JSObject().put("ok", true))
    }
  }

  private fun opisBledu(kod: Int): String = when (kod) {
    SpeechRecognizer.ERROR_NO_MATCH -> "nie rozpoznano słów"
    SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "nic nie usłyszałem"
    SpeechRecognizer.ERROR_AUDIO -> "błąd mikrofonu"
    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "brak zgody na mikrofon"
    SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "rozpoznawanie jest zajęte, spróbuj za chwilę"
    13 -> "polski pakiet mowy offline nie jest pobrany" // ERROR_LANGUAGE_UNAVAILABLE
    12 -> "telefon nie obsługuje polskiego bez internetu" // ERROR_LANGUAGE_NOT_SUPPORTED
    else -> "błąd rozpoznawania mowy ($kod)"
  }
}
