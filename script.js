let dayCount = 0;
let map;
let mapInitialized = false;
let markers = [];
let directionsRenderers = [];
let durationOverlays = [];

const planner = document.getElementById("planner");

const routeColors = [
  "#e53935", // red
  "#1e88e5", // blue
  "#43a047", // green
  "#fb8c00", // orange
  "#8e24aa", // purple
  "#00897b", // teal
  "#6d4c41"  // brown
];

document.getElementById("export").onclick = exportExcel;

document.getElementById("export-kml").onclick = exportKML;

document.getElementById("toggle-map").onclick = toggleMap;

document.getElementById("add-day").onclick = addDay;

/* =========================
   DAY MANAGEMENT
========================= */

function addDay() {
  dayCount++;

  const day = document.createElement("div");
  day.className = "day-column";

  day.innerHTML = `
    <div class="day-header">
      <input class="day-title" value="Day ${dayCount}">
      <button class="remove-day">✖</button>
    </div>
    <button class="add-activity">➕ Activity</button>
    <div class="activities"></div>
  `;

  const activities = day.querySelector(".activities");

  day.querySelector(".add-activity").onclick = () => {
    addActivity(activities);
    recalcTimes(activities);
  };

  day.querySelector(".remove-day").onclick = () => {
    day.remove();
    renumberDays();
  };

  planner.appendChild(day);
}

function renumberDays() {
  document.querySelectorAll(".day-column").forEach((day, i) => {
    const input = day.querySelector(".day-title");
    if (input.value.startsWith("Day")) {
      input.value = `Day ${i + 1}`;
    }
  });
}

/* =========================
   ACTIVITIES
========================= */

function addActivity(container) {
  const row = document.createElement("div");
  row.className = "activity-row";

  row.innerHTML = `
    <select class="type">
      <option value="DEP">DEP</option>
      <option value="STOP">STOP</option>
      <option value="O/N">O/N</option>
    </select>

    <input class="place" placeholder="Search location">

    <div class="time-wrapper"></div>

    <button class="remove-activity">✖</button>
  `;

  container.appendChild(row);

  updateTypeClass(row);

  const typeSelect = row.querySelector(".type");
  const timeWrapper = row.querySelector(".time-wrapper");

  typeSelect.addEventListener("change", () => {
    updateTypeClass(row);
    buildTimeUI(row, container);
    recalcTimes(container);
  });

  row.querySelector(".remove-activity").onclick = () => {
    row.remove();
    recalcTimes(container);
  };

  buildTimeUI(row, container);

  attachGoogleAutocomplete(row.querySelector(".place"), row, container);
}


function createStayDurationDropdown(target, row, container, callback) {
  document.querySelectorAll(".time-dropdown").forEach(d => d.remove());

  const dropdown = document.createElement("div");
  dropdown.className = "time-dropdown";

  for (let h = 0; h < 12; h++) {
    for (let m = 0; m < 60; m += 15) {

      const value = String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");

      const item = document.createElement("div");
      item.className = "time-option";
      item.textContent = value;

      item.onclick = () => {
        row.dataset.stayDuration = value;
        target.textContent = "Duration: ⏱ " + value;

        dropdown.remove();

        // Call callback if provided
        if (callback) callback(value);

        // Recalculate subsequent trips
        updatePlannerTimes(container);
      };

      dropdown.appendChild(item);
    }
  }

  target.appendChild(dropdown);
}

/* =========================
   TIME DROPDOWN (15min)
========================= */

function createTimeDropdown(target, container, callback) {

  document.querySelectorAll(".time-dropdown").forEach(d => d.remove());

  const dropdown = document.createElement("div");
  dropdown.className = "time-dropdown";

  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m += 15) {

      const value =
        String(h).padStart(2, "0") +
        ":" +
        String(m).padStart(2, "0");

      const item = document.createElement("div");
      item.className = "time-option";
      item.textContent = value;

      item.onclick = () => {
        target.textContent = value;
        target.dataset.value = value;
        dropdown.remove();
        if (callback) callback();
      };

      dropdown.appendChild(item);
    }
  }

  target.appendChild(dropdown);
}

/* =========================
   STAY DURATION SELECTOR
========================= */

function createStayDurationSelector(row, container) {

  const dropdown = document.createElement("div");
  dropdown.className = "time-dropdown";

  for (let h = 0; h < 12; h++) {
    for (let m = 0; m < 60; m += 15) {

      const value =
        String(h).padStart(2, "0") +
        ":" +
        String(m).padStart(2, "0");

      const item = document.createElement("div");
      item.className = "time-option";
      item.textContent = "Stay " + value;

      item.onclick = () => {
        row.dataset.stayDuration = value;
        dropdown.remove();
        recalcTimes(container);
      };

      dropdown.appendChild(item);
    }
  }

  row.appendChild(dropdown);
}

/* =========================
   GOOGLE AUTOCOMPLETE + DIRECTIONS
========================= */

function attachGoogleAutocomplete(input, row, container) {
  if (!window.google || !google.maps || !google.maps.places) return;

  const autocomplete = new google.maps.places.Autocomplete(input, {
    fields: ["geometry"]
  });

  autocomplete.addListener("place_changed", async () => {
    const place = autocomplete.getPlace();
    if (!place.geometry) return;

    row.dataset.lat = place.geometry.location.lat();
    row.dataset.lng = place.geometry.location.lng();

    // Update all times AFTER travel durations calculated
    await updatePlannerTimes(container);
  });
}

// =========================
// ASYNC TRAVEL DURATION + TIME UPDATE
// =========================

async function updatePlannerTimes(container) {
  const rows = [...container.querySelectorAll(".activity-row")];

  let prevDeparture = "08:00";

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const type = row.querySelector(".type").value;

    let travel = "00:00";

    // --- Calculate travel from previous row ---
    if (i > 0) {
      const prev = rows[i - 1];
      if (prev.dataset.lat && row.dataset.lat) {
        travel = await getTravelDuration(prev, row);
        prev.dataset.travelDuration = travel;

        // Check if a travel block already exists
        let travelBlock = prev.nextElementSibling;
        if (!travelBlock || !travelBlock.classList.contains("duration-block") || !travelBlock.classList.contains("travel")) {
          // Insert new travel block
          insertDurationBlock(prev, "🚗 → " + travel, "travel");
        } else {
          // Update existing travel block
          travelBlock.textContent = "🚗 → " + travel;
        }
      }
    }

    // --- STOP logic ---
    if (type === "STOP") {
      const arrival = addTimes(prevDeparture, travel);
      row.dataset.arrivalTime = arrival;

      const stay = row.dataset.stayDuration || "00:00";
      const departure = addTimes(arrival, stay);
      row.dataset.departureTime = departure;

      const wrapper = row.querySelector(".time-wrapper");
      wrapper.querySelector(".arrival-time").textContent = "↓ " + arrival;
      wrapper.querySelector(".stay-duration").textContent = "⏱ " + stay;
      wrapper.querySelector(".departure-time").textContent = "↑ " + departure;

      prevDeparture = departure;
    }

    // --- DEP logic ---
    if (type === "DEP") {
      prevDeparture = row.dataset.departureTime || "08:00";
    }
  }
}


// =========================
// PROMISE-BASED DURATION CALCULATION
// =========================
function getTravelDuration(originRow, destRow) {
  return new Promise((resolve) => {
    const service = new google.maps.DirectionsService();

    service.route(
      {
        origin: { lat: +originRow.dataset.lat, lng: +originRow.dataset.lng },
        destination: { lat: +destRow.dataset.lat, lng: +destRow.dataset.lng },
        travelMode: google.maps.TravelMode.DRIVING
      },
      (result, status) => {
        if (status === "OK") {
          const seconds = result.routes[0].legs[0].duration.value;
          resolve(secondsToHHMM(seconds));
        } else {
          resolve("00:00");
        }
      }
    );
  });
}


function secondsToHHMM(sec) {

  let totalMinutes = Math.ceil(sec / 60);

  // Round UP to nearest 10 minutes
  totalMinutes = Math.ceil(totalMinutes / 10) * 10;

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return `${String(hours).padStart(2,"0")}:${String(minutes).padStart(2,"0")}`;
}


function addTimes(t, d) {
  const [h1, m1] = t.split(":").map(Number);
  const [h2, m2] = d.split(":").map(Number);
  const total = h1 * 60 + m1 + h2 * 60 + m2;
  return `${String(Math.floor(total/60)%24).padStart(2,"0")}:${String(total%60).padStart(2,"0")}`;
}

/* =========================
   DURATION BLOCK
========================= */

function insertDurationBlock(afterRow, text, type) {

  const block = document.createElement("div");
  block.className = "duration-block " + type;
  block.innerHTML = text;

  afterRow.after(block);

  // Smooth animation
  requestAnimationFrame(() => {
    block.classList.add("show");
  });
}

function updateTypeClass(row) {
  const type = row.querySelector(".type").value;

  row.classList.remove("type-DEP", "type-STOP", "type-ON");

  if (type === "DEP") row.classList.add("type-DEP");
  if (type === "STOP") row.classList.add("type-STOP");
  if (type === "O/N") row.classList.add("type-ON");
}

function exportExcel() {

  const wb = XLSX.utils.book_new();
  const wsData = [];

  const title = document.querySelector("h1").innerText;
  const days = [...document.querySelectorAll(".day-column")];

  if (days.length === 0) {
    alert("No days to export.");
    return;
  }

  /* =========================
     ROW 1 - TITLE
  ========================= */

  wsData.push([title]);

  /* =========================
     ROW 2 - DAY HEADERS
  ========================= */

  const dayHeaders = days.map(day =>
    day.querySelector(".day-title").value
  );

  wsData.push(dayHeaders);

  /* =========================
     ROW 3+ - ACTIVITIES
  ========================= */

  const maxRows = Math.max(...days.map(day =>
    day.querySelectorAll(".activity-row").length
  ));

  for (let i = 0; i < maxRows; i++) {

    const row = [];

    days.forEach(day => {

      const activities = day.querySelectorAll(".activity-row");
      const activity = activities[i];

      if (!activity) {
        row.push("");
        return;
      }

      const type = activity.querySelector(".type").value;
      const place = activity.querySelector(".place").value;
      let time = "";

      // DEP
      if (type === "DEP") {
        time = activity.dataset.departureTime || "";
      }

      // STOP
      if (type === "STOP") {
        const arr = activity.dataset.arrivalTime || "";
        const dep = activity.dataset.departureTime || "";
        time = `Arr: ${arr} | Dep: ${dep}`;
      }

      // O/N
      if (type === "O/N") {
        time = `Arr: ${activity.dataset.arrivalTime || ""}`;
      }

      let cellText = `${place} ${type} ${time}`;

      // Travel duration
      if (activity.dataset.travelDuration) {
        cellText += ` (${activity.dataset.travelDuration})`;
      }

      // Stay duration
      if (activity.dataset.stayDuration) {
        cellText += ` (${activity.dataset.stayDuration})`;
      }

      row.push(cellText);
    });

    wsData.push(row);
  }

  /* =========================
     CREATE SHEET
  ========================= */

  const ws = XLSX.utils.aoa_to_sheet(wsData);

  const range = XLSX.utils.decode_range(ws['!ref']);

  /* =========================
     STYLING
  ========================= */

  for (let R = 0; R <= range.e.r; ++R) {
    for (let C = 0; C <= range.e.c; ++C) {

      const cellRef = XLSX.utils.encode_cell({ r: R, c: C });
      if (!ws[cellRef]) continue;

      ws[cellRef].s = {
        border: {
          top: { style: "thin" },
          bottom: { style: "thin" },
          left: { style: "thin" },
          right: { style: "thin" }
        },
        alignment: {
          vertical: "center",
          horizontal: "center",
          wrapText: true
        }
      };

      // Row 1 - Title
      if (R === 0) {
        ws[cellRef].s.font = { bold: true };
        ws[cellRef].s.fill = {
          fgColor: { rgb: "BDD7EE" }
        };
      }

      // Row 2 - Day Headers
      if (R === 1) {
        ws[cellRef].s.font = { bold: true };
        ws[cellRef].s.fill = {
          fgColor: { rgb: "C6E0B4" }
        };
      }

      // Alternating rows starting from Row 3
      if (R >= 2 && R % 2 === 0) {
        ws[cellRef].s.fill = {
          fgColor: { rgb: "FCE4D6" }
        };
      }
    }
  }

  /* =========================
     AUTO COLUMN WIDTH
  ========================= */

  const colWidths = wsData[0].map((_, colIndex) => {
    return {
      wch: Math.max(
        ...wsData.map(row =>
          row[colIndex] ? row[colIndex].length : 10
        )
      ) + 2
    };
  });

  ws['!cols'] = colWidths;

  /* =========================
     MERGE TITLE ROW
  ========================= */

  ws['!merges'] = [{
    s: { r: 0, c: 0 },
    e: { r: 0, c: dayHeaders.length - 1 }
  }];

  XLSX.utils.book_append_sheet(wb, ws, "Trip");

  XLSX.writeFile(wb, `${title}.xlsx`);
}

function exportKML() {

  const days = [...document.querySelectorAll(".day-column")];

  if (days.length === 0) {
    alert("No days to export.");
    return;
  }

  let kml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  kml += `<kml xmlns="http://www.opengis.net/kml/2.2">\n`;
  kml += `<Document>\n`;
  kml += `<name>${document.querySelector("h1").innerText}</name>\n`;

  days.forEach(day => {

    const dayTitle = day.querySelector(".day-title").value;
    const rows = [...day.querySelectorAll(".activity-row")];

    if (rows.length === 0) return;

    kml += `<Folder>\n`;
    kml += `<name>${dayTitle}</name>\n`;

    let coordinates = "";

    rows.forEach(row => {

      const lat = row.dataset.lat;
      const lng = row.dataset.lng;
      if (!lat || !lng) return;

      const place = row.querySelector(".place").value;
      const type = row.querySelector(".type").value;
      let time = "";

    // DEP
    if (type === "DEP") {
      time = row.dataset.departureTime || "";
    }

    // STOP
    if (type === "STOP") {
      const arr = row.dataset.arrivalTime || "";
      const dep = row.dataset.departureTime || "";
      time = `Arr: ${arr} | Dep: ${dep}`;
    }

    // O/N
    if (type === "O/N") {
      time = `Arr: ${row.dataset.arrivalTime || ""}`;
    }

    let description = `${type} ${time}`;

      if (row.dataset.travelDuration) {
        description += ` | Travel: ${row.dataset.travelDuration}`;
      }

      if (row.dataset.stayDuration) {
        description += ` | Stay: ${row.dataset.stayDuration}`;
      }

      kml += `
        <Placemark>
          <name>${place}</name>
          <description>${description}</description>
          <Point>
            <coordinates>${lng},${lat},0</coordinates>
          </Point>
        </Placemark>
      `;

      coordinates += `${lng},${lat},0 `;
    });

    // Add connecting path
    if (coordinates.trim() !== "") {
      kml += `
        <Placemark>
          <name>${dayTitle} Route</name>
          <Style>
            <LineStyle>
              <color>ff0000ff</color>
              <width>4</width>
            </LineStyle>
          </Style>
          <LineString>
            <tessellate>1</tessellate>
            <coordinates>
              ${coordinates}
            </coordinates>
          </LineString>
        </Placemark>
      `;
    }

    kml += `</Folder>\n`;
  });

  kml += `</Document>\n`;
  kml += `</kml>`;

  // Download file
  const blob = new Blob([kml], { type: "application/vnd.google-earth.kml+xml" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = document.querySelector("h1").innerText + ".kml";
  document.body.appendChild(a);
  a.click();

  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function initMap() {

  map = new google.maps.Map(document.getElementById("map"), {
    center: { lat: 20, lng: 0 },
    zoom: 2
  });

  mapInitialized = true;
}

function toggleMap() {

  const container = document.getElementById("map-container");

  if (container.style.display === "none") {

    container.style.display = "block";

    if (!mapInitialized) {
      initMap();
    }

    // CRITICAL FIX
    setTimeout(() => {
      google.maps.event.trigger(map, "resize");
      renderMapData();
    }, 300);

  } else {

    container.style.display = "none";
  }
}

function renderMapData() {

  if (!map) return;

  // Clear previous markers
  markers.forEach(m => m.setMap(null));
  markers = [];

  // Clear previous routes
  directionsRenderers.forEach(r => r.setMap(null));
  directionsRenderers = [];

  const bounds = new google.maps.LatLngBounds();
  const days = [...document.querySelectorAll(".day-column")];

  days.forEach((day, dayIndex) => {

    const rows = [...day.querySelectorAll(".activity-row")];
    const color = routeColors[dayIndex % routeColors.length];

    const validRows = rows.filter(r => r.dataset.lat && r.dataset.lng);
    if (validRows.length === 0) return;

    let sequenceNumber = 1;

    // =========================
    // CREATE NUMBERED MARKERS
    // =========================

    validRows.forEach(row => {

      const latLng = {
        lat: parseFloat(row.dataset.lat),
        lng: parseFloat(row.dataset.lng)
      };

      bounds.extend(latLng);

      const marker = new google.maps.Marker({
        position: latLng,
        map: map,
        label: {
          text: String(sequenceNumber),
          color: "white",
          fontWeight: "bold"
        },
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 12,
          fillColor: color,
          fillOpacity: 1,
          strokeWeight: 2,
          strokeColor: "#ffffff"
        },
        title: row.querySelector(".place").value
      });

      markers.push(marker);
      sequenceNumber++;
    });

    // =========================
    // BUILD FULL DAY ROUTE
    // =========================

    if (validRows.length >= 2) {

      const directionsService = new google.maps.DirectionsService();

      const origin = {
        lat: parseFloat(validRows[0].dataset.lat),
        lng: parseFloat(validRows[0].dataset.lng)
      };

      const destination = {
        lat: parseFloat(validRows[validRows.length - 1].dataset.lat),
        lng: parseFloat(validRows[validRows.length - 1].dataset.lng)
      };

      const waypoints = validRows.slice(1, -1).map(r => ({
        location: {
          lat: parseFloat(r.dataset.lat),
          lng: parseFloat(r.dataset.lng)
        },
        stopover: true
      }));

      const directionsRenderer = new google.maps.DirectionsRenderer({
        suppressMarkers: true,
        preserveViewport: true,
        polylineOptions: {
          strokeColor: color,
          strokeWeight: 5
        }
      });

      directionsRenderer.setMap(map);
      directionsRenderers.push(directionsRenderer);

      directionsService.route({
        origin,
        destination,
        waypoints,
        travelMode: google.maps.TravelMode.DRIVING
      }, (result, status) => {

        if (status === "OK") {

          directionsRenderer.setDirections(result);

          const route = result.routes[0];

          route.legs.forEach(leg => {

            // Get full overview path of entire route
            const fullPath = result.routes[0].overview_path;

            // Calculate true midpoint of this leg
            let totalDistance = 0;
            leg.steps.forEach(step => totalDistance += step.distance.value);

            let accumulated = 0;
            let midpointLatLng = leg.start_location;

            for (let step of leg.steps) {
              accumulated += step.distance.value;
              if (accumulated >= totalDistance / 2) {
                midpointLatLng = step.start_location;
                break;
              }
            }

            // Use duration in seconds (reliable)
            const seconds = leg.duration.value;
            const formatted = formatSecondsToHhMm(seconds);

            const bubbleSVG = createBubbleSVG("🚗 " + formatted);

            const labelMarker = new google.maps.Marker({
              position: midpointLatLng,
              map: map,
              icon: {
                url: bubbleSVG,
                scaledSize: new google.maps.Size(80, 30),
                anchor: new google.maps.Point(40, 15)


              },
              optimized: false // required for smoother animation
            });

            markers.push(labelMarker);

            // Fade-in animation
            setTimeout(() => {
              labelMarker.setOpacity(1);
            }, 50);

            labelMarker.setOpacity(0);

          });
        }
      });
    }
  });

  if (!bounds.isEmpty()) {
    map.fitBounds(bounds);
  }
}

function formatSecondsToHhMm(seconds) {

  let totalMinutes = Math.ceil(seconds / 60);

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours && minutes) return `${hours}h ${minutes}m`;
  if (hours) return `${hours}h`;
  return `${minutes}m`;
}

function createBubbleSVG(text) {

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="80" height="30">
      <style>
        .bubble {
          fill: rgba(255,255,255,0.88);
          stroke: rgba(0,0,0,0.05);
          stroke-width: 1;
          filter: drop-shadow(0px 1px 3px rgba(0,0,0,0.10));
        }
        .label {
          font-family: Arial, sans-serif;
          font-size: 11px;
          font-weight: 600;
          fill: #222;
          dominant-baseline: middle;
          text-anchor: middle;
        }
      </style>

      <rect x="4" y="5" width="72" height="20" rx="12" ry="12" class="bubble"/>
      <text x="40" y="15" class="label">${text}</text>
    </svg>
  `;

  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function handleStayVisibility(row, container) {

  const type = row.querySelector(".type").value;
  const existing = row.querySelector(".stay-duration");

  // If STOP → ensure stay selector exists
  if (type === "STOP") {

    if (!existing) {
      const stayBar = document.createElement("div");
      stayBar.className = "stay-duration";
      stayBar.textContent = row.dataset.stayDuration || "00:00";

      stayBar.addEventListener("click", (e) => {
        e.stopPropagation();
        createStayDurationDropdown(stayBar, row, container);
      });

      row.insertBefore(stayBar, row.querySelector(".remove-activity"));
    }

  } else {
    // If DEP or O/N → remove stay selector + duration data
    if (existing) existing.remove();
    delete row.dataset.stayDuration;
  }
}

function buildTimeUI(row, container) {
  const type = row.querySelector(".type").value;
  const wrapper = row.querySelector(".time-wrapper");

  wrapper.innerHTML = "";

  if (type === "DEP") {
    const depTime = document.createElement("div");
    depTime.className = "time-select dep-time";
    depTime.dataset.value = row.dataset.departureTime || "08:00";
    depTime.textContent = depTime.dataset.value;

    depTime.addEventListener("click", (e) => {
      e.stopPropagation();
      createTimeDropdown(depTime, container, () => {
        row.dataset.departureTime = depTime.dataset.value;
        updatePlannerTimes(container);
      });
    });

    wrapper.appendChild(depTime);
    row.dataset.departureTime = depTime.dataset.value;
  }
  
  if (type === "O/N") {
    const onContainer = document.createElement("div");
    onContainer.className = "on-time-container";
    onContainer.style.display = "flex";
    onContainer.style.flexDirection = "column";
    onContainer.style.alignItems = "flex-start";
    onContainer.style.gap = "6px";
    onContainer.style.padding = "5px 0";

    // Arrival
    const arrival = document.createElement("div");
    arrival.className = "arrival-time";
    arrival.textContent = "Arrival: --:--";
    onContainer.appendChild(arrival);
    wrapper.appendChild(onContainer);

    // --- Corrected: calculate arrival after travel duration is available ---
    const rows = [...container.querySelectorAll(".activity-row")];
    const index = rows.indexOf(row);

    if (index > 0) {
      const prevRow = rows[index - 1];

      const prevDeparture = prevRow.dataset.departureTime || "08:00";

      // If travelDuration is not yet calculated, wait for it
      if (prevRow.dataset.travelDuration) {
        const arrivalTime = addTimes(prevDeparture, prevRow.dataset.travelDuration);
        row.dataset.arrivalTime = arrivalTime;
        arrival.textContent = "Arrival: " + arrivalTime;
      } else {
        // Wait until travel duration is set, then update arrival
        const observer = new MutationObserver(() => {
          if (prevRow.dataset.travelDuration) {
            const arrivalTime = addTimes(prevDeparture, prevRow.dataset.travelDuration);
            row.dataset.arrivalTime = arrivalTime;
            arrival.textContent = "Arrival: " + arrivalTime;
            observer.disconnect();
          }
        });
        observer.observe(prevRow, { attributes: true, attributeFilter: ["data-travel-duration"] });
      }
    } else {
      // First row default
      row.dataset.arrivalTime = "08:00";
      arrival.textContent = "Arrival: 08:00";
    }
  }

  if (type === "STOP") {
    const stopContainer = document.createElement("div");
    stopContainer.className = "stop-time-container";
    stopContainer.style.display = "flex";
    stopContainer.style.flexDirection = "column";
    stopContainer.style.alignItems = "flex-start";
    stopContainer.style.gap = "6px";
    stopContainer.style.padding = "5px 0";

    // Arrival
    const arrival = document.createElement("div");
    arrival.className = "arrival-time";
    arrival.textContent = "Arrival: --:--";

    // Duration
    const duration = document.createElement("div");
    duration.className = "stay-duration";
    duration.textContent = "Duration: ⏱ " + (row.dataset.stayDuration || "00:00");
    duration.style.cursor = "pointer";

    // Departure
    const departure = document.createElement("div");
    departure.className = "departure-time";
    departure.textContent = "Departure: ↑ --:--";

    // When duration changes, update departure immediately
    duration.addEventListener("click", (e) => {
      e.stopPropagation();
      createStayDurationDropdown(duration, row, container, (newDuration) => {
        const arrivalTime = row.dataset.arrivalTime || "08:00";
        const departureTime = addTimes(arrivalTime, newDuration);
        row.dataset.departureTime = departureTime;
        departure.textContent = "Departure: ↑ " + departureTime;
      });
    });

    stopContainer.appendChild(arrival);
    stopContainer.appendChild(duration);
    stopContainer.appendChild(departure);

    wrapper.appendChild(stopContainer);

    if (!row.dataset.stayDuration) row.dataset.stayDuration = "00:00";
  }
}


// Close all time dropdowns when clicking outside
document.addEventListener("click", () => {
  document.querySelectorAll(".time-dropdown").forEach(d => d.remove());
});