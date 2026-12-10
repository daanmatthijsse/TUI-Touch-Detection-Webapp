# TUI Touch Detection

Een webapp voor capacitieve touch- en Tangible User Interface-proeven.

## Werking

- De Raspberry Pi opent de app als **controller** en leest de touchscreencontacten via browser Pointer Events.
- De laptop opent de app als **viewer** en kijkt live mee.
- Een Node.js-server verdeelt de touchframes via WebSocket.
- De server bewaart geen touchhistorie; alleen het meest recente frame staat tijdelijk in het geheugen.

## Publieke hosting met Render

1. Maak een GitHub-repository en upload de inhoud van deze map.
2. Maak een account op Render en kies **New > Blueprint**.
3. Koppel de GitHub-repository. Render leest `render.yaml` en maakt de webservice aan.
4. Wacht tot de deployment klaar is. Render geeft een publieke HTTPS-URL, bijvoorbeeld `https://jouw-app.onrender.com`.
5. Open in Render **Environment** en kopieer de gegenereerde `CONTROL_TOKEN`. Deel deze token niet met kijkers.
6. Open op de Raspberry Pi:
   `https://JOUW-APP.onrender.com/?mode=controller`
   Vul de `CONTROL_TOKEN` in.
7. Open op de laptop:
   `https://JOUW-APP.onrender.com/?mode=viewer`

De controller-token is alleen nodig op de Raspberry Pi. Kijkers kunnen zonder token meekijken.

## Lokaal testen

Vereist Node.js 20 of hoger.

```bash
npm install
```

Maak een geheim token en start:

```bash
# Linux/macOS
CONTROL_TOKEN="kies-een-lange-willekeurige-token" npm start
```

PowerShell:

```powershell
$env:CONTROL_TOKEN="kies-een-lange-willekeurige-token"
npm start
```

Open `http://localhost:3000/?mode=controller` en gebruik de token. Open een tweede tab of ander apparaat op hetzelfde netwerk als viewer. Voor toegang vanaf andere apparaten op het lokale netwerk moet de hostfirewall poort 3000 toestaan.

## Gebruik

- Controller: `/?mode=controller`
- Viewer: `/?mode=viewer`
- De controllerpagina ontvangt echte pointer/touchcontacten op het grote touchvlak.
- De viewer toont dezelfde contactpunten en berekende groepen.
- Detectieafstand is instelbaar in pixels van de controllerweergave.

## Belangrijke technische beperkingen

1. De browser moet ieder contact als afzonderlijke Pointer Event ontvangen. Dit hangt af van touchscreencontroller, driver, browser en OS.
2. Dit prototype gebruikt geen evdev of native Linux input. Als Chromium de passieve geleidende pads niet als afzonderlijke touchpunten ziet, kan de webapp ze ook niet uitlezen.
3. Het aantal objecten is een schatting: contactpunten die dichter bij elkaar liggen dan de ingestelde afstand worden als één groep beschouwd. Een groep met 3 of meer punten telt als object.
4. Object-ID en driehoekspatroonherkenning zijn nog niet geïmplementeerd. De huidige versie telt clusters en tekent ringen.
5. Afstanden worden weergegeven in pixels van de controllerweergave, niet in millimeters.
6. De controllerverbinding is met een gedeelde geheime token beveiligd. Gebruik een lange unieke token en deel alleen de viewer-URL met kijkers.
7. De gratis hostinglaag kan bij inactiviteit slapen; de eerste verbinding kan dan langer duren. Controleer actuele hostingvoorwaarden van Render.

## Gezondheidstest

`/health` geeft JSON terug als de server actief is.
