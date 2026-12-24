<a name="top"></a>
<h1 align="center">ORBITAL WATCH</h1>

<p align="center">
  <strong>Follow a real asteroid flyby. Change one assumption. Watch the physics play out on Earth.</strong>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> &nbsp;·&nbsp;
  <a href="#lviv-demo">Lviv demo</a> &nbsp;·&nbsp;
  <a href="#inside-mission-control">Architecture</a> &nbsp;·&nbsp;
  <a href="#development">Development</a> &nbsp;·&nbsp;
  <a href="docs/README.uk.md">Українською</a>
</p>

[![Orbital Watch overview with the Sun, Earth, the orbit of 2019 YZ3 and weekly NASA telemetry](docs/media/overview.jpg)](docs/media/overview.jpg)

**How close is “near Earth”?** In the week shown above, NASA listed 40 flybys. The closest object in the feed passed more than 22 times the average distance from Earth to the Moon.

Orbital Watch puts those numbers in context. Explore a week of close approaches, compare orbits, and carry one object's estimated size and speed into a hypothetical impact. The same dashboard shows solar activity, satellite tracks, and a briefing you can question in English or Ukrainian.

## Quick start

With Docker and Docker Compose installed, run these commands from a terminal.

```sh
git clone https://github.com/FlyingYura/orbital-watch.git
cd orbital-watch
docker compose up --build -d --wait
```

Open **[Orbital Watch](http://127.0.0.1:5187/)** in a WebGL-capable browser. The [interactive API docs](http://127.0.0.1:5187/docs) run on the same port. On Windows, you can also double-click [`start.cmd`](start.cmd) after cloning.

The first build needs internet access. The app starts with NASA's shared `DEMO_KEY` and works without a language model. For regular use, copy [`.env.example`](.env.example) to `.env`, set `NASA_KEY` to your [NASA API key](https://api.nasa.gov/), and run `docker compose up -d --wait` again.

## Lviv demo

The [NEO Radar entry](docs/media/radar.jpg) for **2019 YZ3** shows a miss distance of **8,786,966 km**. For this exercise, the simulator keeps the object's estimated diameter and relative speed, then lets you choose the impact location and angle.

> [!IMPORTANT]
> **Lviv, Ukraine is a fictional impact site in this demonstration.** The real asteroid passes far from Earth. The overlays illustrate a simplified model and cannot predict local damage or guide emergency decisions.

[![Impact Lab centers on Lviv, Ukraine, zooms from the globe to Sentinel-2 imagery, animates a model wave and returns to the globe](docs/media/lviv-zoom.gif)](docs/media/lviv-detail.jpg)

<p align="center">
  <a href="docs/media/lviv.jpg">Globe view</a> &nbsp;·&nbsp;
  <a href="docs/media/lviv-detail.jpg">Full-resolution satellite view</a>
</p>

1. In **NEO Radar**, set the week to start on `2026-12-21`, choose **2019 YZ3**, and click **Simulate impact**.
2. In **Impact Lab**, enter `Lviv, Ukraine` and press **Enter**. You can also rotate the globe and click a point or enter coordinates.
3. Choose **Fit impact** to frame the estimated shock radius. The amber line marks its extent and the red line marks the estimated crater rim on land. Use the wheel, pinch gesture, or **+ / −** to inspect the surface.
4. Try halving the velocity while keeping the diameter fixed. The kinetic energy drops to **one quarter**. Choose **Read scenario report** to compare the exercise with the original flyby.

<sub>Satellite imagery in the Lviv close-up and animation: <a href="https://s2maps.eu/">Sentinel-2 cloudless</a> by <a href="https://eox.at/">EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data 2024). Reprojected with simulation overlays under <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC BY-NC-SA 4.0</a>.</sub>

## Explore the dashboard

| [NEO Radar](docs/media/radar.jpg) | [Solar Weather](docs/media/solar.jpg) |
|:---|:---|
| [![Camera transition between the orbital overview and asteroid telemetry](docs/media/radar-flight.gif)](docs/media/radar-flight.gif) | [![Animated coronal mass ejection traveling from the Sun toward Earth](docs/media/solar-weather.gif)](docs/media/solar-weather.gif) |
| Compare diameter, velocity, miss distance and NASA's hazard classification. **1 LD** is approximately **384,400 km**. | Review reported flares, coronal mass ejections and peak storm Kp. The wave illustrates the mechanism. Its timing and direction are simulated. |
| **[Space Traffic](docs/media/traffic.jpg)** | **[AI Commander](docs/media/commander.jpg)** |
| [![Earth with sampled orbital tracks and ISS pass times](docs/media/traffic.jpg)](docs/media/traffic.jpg) | [![Mission briefing combining weekly flybys, the selected object and an impact exercise](docs/media/commander.jpg)](docs/media/commander.jpg) |
| Switch to **Space Traffic** inside Impact Lab. Inspect a sample of stations, Starlink satellites and debris, then check upcoming ISS passes for a supported city. | Read the combined report or ask *“Which asteroid comes closest this week?”* Use **Full report** to open the complete briefing. |

Scroll through the six scenes or use the navigation bar to jump directly between them. **Launch console** opens a workspace with persistent controls. Press **Esc** to return to the tour.

## Inside Mission Control

The browser draws the scene. Python retrieves the observations and calculates the numbers. LangGraph runs the orbital and solar analyses in parallel, then passes both results to the commander.

```mermaid
flowchart LR
    A["NASA NeoWs + JPL SBDB"] --> O["Orbital Agent"]
    B["NASA DONKI"] --> W["Space Weather Agent"]
    O --> C["Mission Commander"]
    W --> C
    C --> API["FastAPI"]
    API <-->|Optional chat| L["LM Studio · Qwen"]
    D["CelesTrak"] --> S["Skyfield · SGP4"]
    S --> API
    P["Python impact model"] --> API
    G["GeoNames · SQLite"] --> API
    API --> UI["Three.js · GLSL · GSAP"]
```

| Component | What to look for |
|:---|:---|
| [`web/scene.js`](web/scene.js) | Keplerian orbits, procedural asteroid meshes, solar plasma and Earth's atmosphere |
| [`web/lens.js`](web/lens.js) | Globe picking, geographic projection, satellite tiles and distance-based rings |
| [`web/app.js`](web/app.js) | Scroll transitions, telemetry, scenario controls and the report reader |
| [`server.py`](server.py) | Async data clients, the three-node graph, numerical models and chat routing |
| [`places.py`](places.py) | Multilingual city search, a local SQLite index and opt-in online geocoding |
| [`Dockerfile`](Dockerfile) · [`compose.yaml`](compose.yaml) | Vite builds the frontend in a Node stage. FastAPI serves the compiled assets and API from one Python container. |

### Reading the numbers

**Observations.** A weekly feed can contain more objects than the globe displays. The app selects up to ten from the nearest, largest and priority groups. A potentially hazardous asteroid classification does not imply an imminent collision. Orbit shapes use JPL elements in a two-body approximation. Object sizes and animation speed are exaggerated for readability.

**Simulation.** The calculator assumes a spherical body with density 3,000 kg/m³. It uses the midpoint of the reported diameter range and starts with the flyby speed. For diameter *d*, density *ρ* and speed *v* in SI units,

$$E = \frac{1}{2}mv^2 = \frac{\pi}{12}\rho d^3 v^2$$

This explains why doubling the diameter multiplies the energy by eight, while doubling speed multiplies it by four. The calculator converts joules to megatons of TNT using 4.184 × 10¹⁵ J per megaton and uses 10 Mt as the Tunguska comparison.

<details>
<summary><strong>Model limits and data freshness</strong></summary>

- Crater and shock estimates use power laws based on the vertical component of velocity. The seismic proxy assumes 0.01% energy transfer. The water model assigns 0.1% to an idealized wave at 100 km. Atmospheric breakup, terrain, bathymetry and coastal flooding are outside the model.
- The ISS proximity calculation samples one-minute intervals over 90 minutes and can miss shorter encounters. Pass estimates cover 72 hours, use a 10° elevation threshold and approximate sunlight and darkness. Clouds are not modeled.
- The backend caches NeoWs and DONKI for 30 minutes, JPL elements for one day and CelesTrak data for 150 minutes. The UI refreshes the selected week every 30 minutes. If the initial feed is unavailable, the app can show a labeled [archived snapshot](web/snapshot.json).
- Weekly solar reports describe past activity. They cannot establish whether a specific GPS receiver is currently affected.
- The first city search builds a local index. Satellite imagery loads from EOX when zoomed in. Polar regions and failed tile requests retain the procedural globe.

</details>

## Development

<details>
<summary><strong>Configuration and local AI</strong></summary>

Keep credentials in a local `.env` file outside `web/`. Compose passes configuration at runtime. Both Git and the Docker build context exclude the private file.

| Variable | Default | Purpose |
|:---|:---|:---|
| `NASA_KEY` | `DEMO_KEY` | NASA API access |
| `ORBITAL_PORT` | `5187` | Host port for the Docker app |
| `TEXT_MODEL` | `qwen2.5-7b-instruct` | Model identifier in LM Studio |
| `LMSTUDIO_URL` | `http://127.0.0.1:1234/v1` | Model endpoint for native Python |
| `DOCKER_LMSTUDIO_URL` | `http://host.docker.internal:1234/v1` | Model endpoint from the container |
| `GEOCODER_URL` | `https://nominatim.openstreetmap.org/search` | Compatible online place search endpoint |

For open-ended questions, load the configured model in LM Studio and start its local server on port 1234. The model runs on the host. Without it, the graph still generates a structured briefing and handles supported commands. Python supplies the numerical impact report directly.

City suggestions use local data. Clicking **Search addresses & landmarks online** sends the query to the configured geocoder. Voice input uses the browser's Web Speech API and may send audio to the browser's recognition provider.

</details>

<details>
<summary><strong>Run the development servers without Docker</strong></summary>

Use Node.js 22.12+ and Python 3.12 or 3.13. Stop the Compose app first if it occupies port 5187.

```sh
npm ci
python -m venv .venv
```

Activate the environment with `source .venv/bin/activate` on macOS or Linux, or `.\.venv\Scripts\Activate.ps1` in PowerShell. Then start the backend.

```sh
python -m pip install -r requirements.txt
python -m uvicorn server:app --port 8097
```

In a second terminal, run `npm run dev`. Vite serves the client on port 5187 and proxies `/api` to FastAPI. Run `npm run build` to generate `web/dist/`.

</details>

<details>
<summary><strong>API, browser checks and Docker commands</strong></summary>

| Endpoint | Result |
|:---|:---|
| [`GET /api/mission`](http://127.0.0.1:5187/api/mission) | A seven-day flyby and space weather briefing |
| [`GET /api/impact`](http://127.0.0.1:5187/api/impact?d=50&v=15&angle=45&water=false) | Calculated energy and simplified effects |
| [`GET /api/traffic`](http://127.0.0.1:5187/api/traffic) | Satellite positions, sampled separations and ISS passes |
| [`GET /api/places`](http://127.0.0.1:5187/api/places?q=Lviv) | Local city matches |
| `POST /api/places/online` | Explicit online search |
| `POST /api/chat` | A response and a suggested scene action |

The Playwright checks use Microsoft Edge and expect the app on port 5187. Install the test dependencies with `npm ci` even when serving the app through Docker.

```sh
npm test
node verify-places.mjs
node verify-lens.mjs
```

The satellite test needs network access. Captures go into the ignored `checks/` directory.

```sh
docker compose ps
docker compose logs -f app
docker compose up --build -d --wait
docker compose down
```

Stopping Compose preserves the named volume containing the city index and API cache.

</details>

## Data and credits

- [NASA NeoWs and DONKI](https://api.nasa.gov/) and [JPL Small-Body Database](https://ssd-api.jpl.nasa.gov/doc/sbdb.html) supply close approaches, solar events and orbital elements.
- [CelesTrak](https://celestrak.org/) supplies orbital elements for the traffic view. [Natural Earth](https://www.naturalearthdata.com/) coastlines arrive through [world-atlas](https://github.com/topojson/world-atlas).
- City names are indexed from [GeoNames](https://download.geonames.org/export/dump/readme.txt) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Online geocoding uses [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) with data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
- The 2024 satellite layer is licensed for noncommercial use. Review [EOX licensing](https://www.eox.at/2025/03/sentinel-2-cloudless-2024/) before commercial deployment.

<p align="center"><a href="#top">Back to top ↑</a></p>
