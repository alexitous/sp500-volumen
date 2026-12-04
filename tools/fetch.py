"""Descarga las acciones del S&P 500 y su volumen negociado del último día cerrado.

Salida: data/sp500.json
  date      día bursátil (YYYY-MM-DD)
  stocks    [{s: ticker, n: nombre, sec: sector, ind: subindustria,
              p: cierre, ch: % cambio vs. cierre anterior,
              v: acciones negociadas, dv: volumen en $ = v * p}]
Uso: python tools/fetch.py
"""
import io
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import requests
import yfinance as yf

OUT = Path(__file__).resolve().parent.parent / "data" / "sp500.json"
WIKI = "https://en.wikipedia.org/wiki/List_of_S%26P_500_companies"

SECTORES = {
    "Information Technology": "Tecnología",
    "Health Care": "Salud",
    "Financials": "Finanzas",
    "Consumer Discretionary": "Consumo discrecional",
    "Communication Services": "Comunicaciones",
    "Industrials": "Industria",
    "Consumer Staples": "Consumo básico",
    "Energy": "Energía",
    "Utilities": "Servicios públicos",
    "Real Estate": "Inmobiliario",
    "Materials": "Materiales",
}


def constituents():
    r = requests.get(WIKI, headers={"User-Agent": "Mozilla/5.0 (sp500-volumen; github.com/alexitous)"}, timeout=30)
    r.raise_for_status()
    t = pd.read_html(io.StringIO(r.text))[0]
    return [
        {
            "s": row["Symbol"].strip(),
            "y": row["Symbol"].strip().replace(".", "-"),  # BRK.B -> BRK-B en Yahoo
            "n": row["Security"].strip(),
            "sec": SECTORES.get(row["GICS Sector"], row["GICS Sector"]),
            "ind": row["GICS Sub-Industry"],
        }
        for _, row in t.iterrows()
    ]


def main():
    comps = constituents()
    print(f"{len(comps)} empresas en el índice")
    d = yf.download([c["y"] for c in comps], period="10d", interval="1d",
                    auto_adjust=False, progress=False, threads=True, group_by="column")
    close, vol = d["Close"], d["Volume"]
    # último día con la sesión ya cerrada: si la última fila es de hoy y aún no son
    # las 21:15 UTC (cierre de Nueva York + margen), se usa el día anterior
    now = datetime.now(timezone.utc)
    rows = close.dropna(how="all").index
    last = rows[-1]
    if last.date() == now.date() and (now.hour, now.minute) < (21, 15):
        last = rows[-2]
    i = list(close.index).index(last)
    prev = close.index[i - 1]

    stocks, missing = [], []
    for c in comps:
        y = c["y"]
        try:
            p, v, p0 = float(close.at[last, y]), float(vol.at[last, y]), float(close.at[prev, y])
        except KeyError:
            p = v = p0 = float("nan")
        if not (p == p and v == v and v > 0):
            missing.append(c["s"])
            continue
        stocks.append({
            "s": c["s"], "n": c["n"], "sec": c["sec"], "ind": c["ind"],
            "p": round(p, 2),
            "ch": round((p / p0 - 1) * 100, 2) if p0 == p0 and p0 > 0 else 0,
            "v": int(v),
            "dv": round(p * v),
        })
    stocks.sort(key=lambda x: -x["dv"])
    print(f"día {last.date()}: {len(stocks)} con datos, sin datos: {missing}")
    if len(stocks) < 400:
        sys.exit("demasiadas acciones sin datos; no se sobrescribe")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "date": str(last.date()),
        "generated": now.strftime("%Y-%m-%dT%H:%MZ"),
        "stocks": stocks,
    }, ensure_ascii=False, separators=(",", ":")))
    tot = sum(s["dv"] for s in stocks)
    print(f"volumen total ${tot / 1e9:.1f} mil millones; mayor: {stocks[0]['s']} ${stocks[0]['dv'] / 1e9:.2f} mil M")


if __name__ == "__main__":
    main()
