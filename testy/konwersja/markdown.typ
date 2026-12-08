// Próba etapu 0: Markdown → PDF przez Typst + pakiet cmarker (MIT).
// Uruchomienie: typst compile --input plik=<ścieżka .md> --font-path app/public/czcionki markdown.typ wynik.pdf
#import "@preview/cmarker:0.1.10"

#set document(title: "Notatka")
#set page(paper: "a4", margin: (x: 2.2cm, y: 2.2cm), numbering: "1")
#set text(font: "Liberation Sans", size: 11pt, lang: "pl")
#set par(justify: false, leading: 0.65em)
#show heading.where(level: 1): set text(size: 18pt)
#show heading: set block(above: 1.2em, below: 0.6em)
#show raw.where(block: true): block.with(fill: luma(244), inset: 8pt, radius: 4pt, width: 100%)
#show quote: block.with(stroke: (left: 3pt + rgb("#e8590c")), inset: (left: 10pt, y: 4pt))
#set table(stroke: 0.5pt + luma(150), inset: 6pt)
#show table.cell.where(y: 0): set text(weight: "bold")

#cmarker.render(read(sys.inputs.plik), scope: (image: (path, alt: none) => image(path, alt: alt)))
