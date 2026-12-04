# S&P 500 · volumen negociado en $

▶ **https://alexitous.github.io/sp500-volumen/**

Mapa de las ~500 acciones del S&P 500 dibujado en un `<canvas>`:

- **Tamaño**: volumen negociado en dólares del último día cerrado (acciones negociadas × precio de cierre). El área de cada pieza es exactamente proporcional a ese volumen.
- **Color**: % de cambio frente al cierre anterior.
- **Disposición**: *squarified treemap*, que busca piezas lo más cuadradas posible. Las acciones están agrupadas por sector (se puede desactivar).
- **Interacción**: pasa el ratón o toca una pieza para ver los datos. Toca un sector para ampliarlo. Puedes buscar por ticker.

Los datos se actualizan solos de lunes a viernes tras el cierre (GitHub Actions → `tools/fetch.py`), con la lista de empresas de Wikipedia y los precios y volúmenes de Yahoo Finance.

```sh
python tools/fetch.py           # regenera data/sp500.json (pip install yfinance pandas lxml requests)
npm i && node tools/shot.mjs    # prueba en Chromium headless y guarda capturas en shots/
```
