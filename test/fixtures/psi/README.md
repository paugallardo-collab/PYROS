# Fixtures PSI

`PSI-69_tabla_5filas.csv` transcribe las **5 primeras filas visibles** de la tabla experimental de FLEX (PSI-69). Se leyeron en la página pública https://psi.nasa.gov/physci/repo/data/investigations/PSI-69 el 2026-12-02 (licencia CC0-1.0, DOI 10.60555/mbq8-0451).

- **Cabeceras:** son las que muestra PSI. La página separa las columnas con tabulaciones; en el fixture se escriben separadas por comas.
- **Celdas vacías:** la fila 4 no reporta el diámetro de extinción visible, y la celda queda vacía, como en PSI.
- **Uso:** solo para pruebas de la ingesta. No es el archivo original de PSI. La app no usa este fixture como dato: un usuario debe descargar el CSV original (`PSI-69_Experimental table_FLEX.csv`, 24 776 bytes) en `data/psi/raw/PSI-69/` y ejecutar `npm run psi:ingest`.
