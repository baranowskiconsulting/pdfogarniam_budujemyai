package pl.pdfogarniam.app

import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Android 15+ rysuje aplikację pod paskiem stanu i paskiem nawigacji. Stuknięcia w tym pasie
    // przejmuje system, więc przyciski u góry nie działały. Odsuwamy treść od pasków systemu
    // (i od klawiatury, żeby nie zasłaniała pól tekstowych).
    val tresc = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(tresc) { v, wciecia ->
      val paski = wciecia.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime(),
      )
      v.setPadding(paski.left, paski.top, paski.right, paski.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }
}
