
        /**
         * =====================================================================
         * ATMOS — Self-Contained, Brave-Mobile-Hardened Live Weather & Time App
         * =====================================================================
         */

        // Safe Storage Wrapper (prevents SecurityError when Brave blocks all cookies)
        const safeStorage = (() => {
            const memory = {};
            return {
                get(key) {
                    try {
                        return window.localStorage.getItem(key);
                    } catch (e) {
                        return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : null;
                    }
                },
                set(key, val) {
                    memory[key] = String(val);
                    try {
                        window.localStorage.setItem(key, String(val));
                    } catch (e) {
                        // In-memory fallback already saved
                    }
                }
            };
        })();

        // Fetch helper with 10-second AbortController timeout
        async function fetchWithTimeout(url, timeoutMs = 10000) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            try {
                const res = await fetch(url, { signal: controller.signal });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return await res.json();
            } finally {
                clearTimeout(timer);
            }
        }

        // Default Preset World Cities
        const DEFAULT_CITIES = [
            { name: 'Vellore', country: 'India', admin1: 'Tamil Nadu', lat: 12.9165, lon: 79.1325, source: 'preset' },
            { name: 'Chennai', country: 'India', admin1: 'Tamil Nadu', lat: 13.0827, lon: 80.2707, source: 'preset' },
            { name: 'London', country: 'United Kingdom', admin1: 'England', lat: 51.5074, lon: -0.1278, source: 'preset' },
            { name: 'New York', country: 'United States', admin1: 'New York', lat: 40.7128, lon: -74.0060, source: 'preset' },
            { name: 'Tokyo', country: 'Japan', admin1: 'Tokyo', lat: 35.6762, lon: 139.6503, source: 'preset' },
            { name: 'Sydney', country: 'Australia', admin1: 'New South Wales', lat: -33.8688, lon: 151.2093, source: 'preset' }
        ];

        // Application State
        const state = {
            currentCity: { ...DEFAULT_CITIES[0] },
            weatherData: null,
            unit: safeStorage.get('atmos_unit') || 'C',
            timeFormat: safeStorage.get('atmos_timeFormat') || '12',
            savedCities: loadSavedCities(),
            lastUpdated: null,
            clockTimer: null,
            searchDebounce: null,
            isLocating: false
        };

        function loadSavedCities() {
            try {
                const raw = safeStorage.get('atmos_savedCities');
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
                }
            } catch (e) {}
            return DEFAULT_CITIES.map(c => ({ ...c }));
        }

        function persistSavedCities() {
            try {
                safeStorage.set('atmos_savedCities', JSON.stringify(state.savedCities));
            } catch (e) {}
        }

        /**
         * WMO Weather Interpretation Codes (0–99)
         */
        function interpretWMO(code) {
            const map = {
                0:  { label: 'Clear Sky', category: 'clear', icon: 'clear' },
                1:  { label: 'Mainly Clear', category: 'clear', icon: 'partly-cloudy' },
                2:  { label: 'Partly Cloudy', category: 'cloudy', icon: 'partly-cloudy' },
                3:  { label: 'Overcast', category: 'cloudy', icon: 'cloudy' },
                45: { label: 'Foggy', category: 'fog', icon: 'fog' },
                48: { label: 'Depositing Rime Fog', category: 'fog', icon: 'fog' },
                51: { label: 'Light Drizzle', category: 'rain', icon: 'drizzle' },
                53: { label: 'Moderate Drizzle', category: 'rain', icon: 'drizzle' },
                55: { label: 'Dense Drizzle', category: 'rain', icon: 'rain' },
                56: { label: 'Freezing Drizzle', category: 'snow', icon: 'snow' },
                57: { label: 'Dense Freezing Drizzle', category: 'snow', icon: 'snow' },
                61: { label: 'Slight Rain', category: 'rain', icon: 'rain' },
                63: { label: 'Moderate Rain', category: 'rain', icon: 'rain' },
                65: { label: 'Heavy Rain', category: 'rain', icon: 'rain' },
                66: { label: 'Freezing Rain', category: 'snow', icon: 'snow' },
                67: { label: 'Heavy Freezing Rain', category: 'snow', icon: 'snow' },
                71: { label: 'Slight Snowfall', category: 'snow', icon: 'snow' },
                73: { label: 'Moderate Snowfall', category: 'snow', icon: 'snow' },
                75: { label: 'Heavy Snowfall', category: 'snow', icon: 'snow' },
                77: { label: 'Snow Grains', category: 'snow', icon: 'snow' },
                80: { label: 'Slight Showers', category: 'rain', icon: 'rain' },
                81: { label: 'Moderate Showers', category: 'rain', icon: 'rain' },
                82: { label: 'Violent Showers', category: 'rain', icon: 'rain' },
                85: { label: 'Slight Snow Showers', category: 'snow', icon: 'snow' },
                86: { label: 'Heavy Snow Showers', category: 'snow', icon: 'snow' },
                95: { label: 'Thunderstorm', category: 'storm', icon: 'storm' },
                96: { label: 'Thunderstorm & Hail', category: 'storm', icon: 'storm' },
                99: { label: 'Heavy Thunderstorm', category: 'storm', icon: 'storm' }
            };
            return map[code] || { label: 'Cloudy', category: 'cloudy', icon: 'cloudy' };
        }

        /**
         * Custom Inline SVG Weather Icons
         */
        function getWeatherSVG(iconKey, isDay = true) {
            switch (iconKey) {
                case 'clear':
                    return isDay
                        ? `<svg viewBox="0 0 64 64" width="100%" height="100%">
                            <circle cx="32" cy="32" r="14" fill="#FBBF24"/>
                            <g stroke="#FDE68A" stroke-width="3.5" stroke-linecap="round">
                                <line x1="32" y1="6" x2="32" y2="12"/><line x1="32" y1="52" x2="32" y2="58"/>
                                <line x1="6" y1="32" x2="12" y2="32"/><line x1="52" y1="32" x2="58" y2="32"/>
                                <line x1="13.6" y1="13.6" x2="17.9" y2="17.9"/><line x1="46.1" y1="46.1" x2="50.4" y2="50.4"/>
                                <line x1="13.6" y1="50.4" x2="17.9" y2="46.1"/><line x1="46.1" y1="17.9" x2="50.4" y2="13.6"/>
                            </g>
                           </svg>`
                        : `<svg viewBox="0 0 64 64" width="100%" height="100%">
                            <path d="M41.5 39.5A16 16 0 0124.5 22.5a16 16 0 012.2-8.1A17 17 0 1049.6 37.3a16 16 0 01-8.1 2.2z" fill="#E2E8F0"/>
                            <circle cx="46" cy="16" r="2" fill="#FDE68A"/><circle cx="52" cy="24" r="1.5" fill="#FDE68A"/>
                           </svg>`;
                case 'partly-cloudy':
                    return isDay
                        ? `<svg viewBox="0 0 64 64" width="100%" height="100%">
                            <circle cx="24" cy="24" r="10" fill="#FBBF24"/>
                            <path d="M22 46h24a10 10 0 001.5-19.9A13 13 0 0023 24.5 9.5 9.5 0 0022 46z" fill="#F8FAFC" opacity="0.95"/>
                           </svg>`
                        : `<svg viewBox="0 0 64 64" width="100%" height="100%">
                            <path d="M29 25a10 10 0 01-10-10c0-1.5.3-2.9.9-4.2A11 11 0 1033.2 24.1c-1.3.6-2.7.9-4.2.9z" fill="#CBD5E1"/>
                            <path d="M22 48h24a10 10 0 001.5-19.9A13 13 0 0023 26.5 9.5 9.5 0 0022 48z" fill="#E2E8F0" opacity="0.92"/>
                           </svg>`;
                case 'fog':
                    return `<svg viewBox="0 0 64 64" width="100%" height="100%">
                        <path d="M18 36h28a9 9 0 001.4-17.9A12 12 0 0020 16.5 8.5 8.5 0 0018 36z" fill="#CBD5E1"/>
                        <g stroke="#E2E8F0" stroke-width="3.5" stroke-linecap="round" opacity="0.85">
                            <line x1="14" y1="43" x2="50" y2="43"/><line x1="18" y1="50" x2="46" y2="50"/>
                        </g>
                    </svg>`;
                case 'drizzle':
                case 'rain':
                    return `<svg viewBox="0 0 64 64" width="100%" height="100%">
                        <path d="M18 38h28a10 10 0 001.5-19.9A13 13 0 0020 16.5 9.5 9.5 0 0018 38z" fill="#CBD5E1"/>
                        <g stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round">
                            <line x1="22" y1="44" x2="19" y2="52"/><line x1="32" y1="44" x2="29" y2="54"/><line x1="42" y1="44" x2="39" y2="52"/>
                        </g>
                    </svg>`;
                case 'snow':
                    return `<svg viewBox="0 0 64 64" width="100%" height="100%">
                        <path d="M18 38h28a10 10 0 001.5-19.9A13 13 0 0020 16.5 9.5 9.5 0 0018 38z" fill="#E2E8F0"/>
                        <g fill="#BAE6FD">
                            <circle cx="22" cy="46" r="2.8"/><circle cx="32" cy="50" r="2.8"/><circle cx="42" cy="46" r="2.8"/>
                        </g>
                    </svg>`;
                case 'storm':
                    return `<svg viewBox="0 0 64 64" width="100%" height="100%">
                        <path d="M18 37h28a10 10 0 001.5-19.9A13 13 0 0020 15.5 9.5 9.5 0 0018 37z" fill="#94A3B8"/>
                        <polygon points="33,38 24,50 31,50 28,60 40,46 33,46" fill="#FBBF24"/>
                    </svg>`;
                default:
                    return `<svg viewBox="0 0 64 64" width="100%" height="100%">
                        <path d="M18 46h28a11 11 0 001.7-21.9A14.5 14.5 0 0020 22.5 10.5 10.5 0 0018 46z" fill="#E2E8F0"/>
                    </svg>`;
            }
        }

        function formatTemp(celsius) {
            if (celsius === undefined || celsius === null || Number.isNaN(celsius)) return '--°';
            const val = state.unit === 'F' ? (celsius * 9) / 5 + 32 : celsius;
            return `${Math.round(val)}°`;
        }

        function degToCompass(deg) {
            const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
            return dirs[Math.round(((deg % 360) / 22.5)) % 16];
        }

        function getUVLabel(uv) {
            if (uv < 3) return 'Low';
            if (uv < 6) return 'Moderate';
            if (uv < 8) return 'High';
            if (uv < 11) return 'Very High';
            return 'Extreme';
        }

        function formatCoordsCardinal(lat, lon) {
            const ns = lat >= 0 ? 'N' : 'S';
            const ew = lon >= 0 ? 'E' : 'W';
            return `${Math.abs(lat).toFixed(4)}° ${ns}, ${Math.abs(lon).toFixed(4)}° ${ew}`;
        }

        function updateAtmosphericBackground(category, isDay) {
            const body = document.body;
            const themeMeta = document.getElementById('themeColorMeta');
            const classes = [
                'bg-clear-day', 'bg-clear-night', 'bg-cloudy-day', 'bg-cloudy-night',
                'bg-rain-day', 'bg-rain-night', 'bg-storm', 'bg-snow-day', 'bg-snow-night', 'bg-fog'
            ];
            body.classList.remove(...classes);

            let bgClass = isDay ? 'bg-clear-day' : 'bg-clear-night';
            let themeColor = isDay ? '#0f4c81' : '#090d16';

            if (category === 'storm') {
                bgClass = 'bg-storm'; themeColor = '#111827';
            } else if (category === 'fog') {
                bgClass = 'bg-fog'; themeColor = '#374151';
            } else if (category === 'snow') {
                bgClass = isDay ? 'bg-snow-day' : 'bg-snow-night';
                themeColor = isDay ? '#475569' : '#1e293b';
            } else if (category === 'rain') {
                bgClass = isDay ? 'bg-rain-day' : 'bg-rain-night';
                themeColor = isDay ? '#1e3a5f' : '#0b1320';
            } else if (category === 'cloudy') {
                bgClass = isDay ? 'bg-cloudy-day' : 'bg-cloudy-night';
                themeColor = isDay ? '#334155' : '#0f172a';
            }

            body.classList.add(bgClass);
            if (themeMeta) themeMeta.setAttribute('content', themeColor);
        }

        /**
         * Status / Error Banner with Optional IP Fallback & Retry
         */
        function showBanner(message, { showIpFallback = false, showRetry = true } = {}) {
            document.getElementById('statusBannerText').textContent = message;
            document.getElementById('ipFallbackBtn').classList.toggle('hidden', !showIpFallback);
            document.getElementById('retryBannerBtn').classList.toggle('hidden', !showRetry);
            document.getElementById('statusBanner').classList.remove('hidden');
        }

        function hideBanner() {
            document.getElementById('statusBanner').classList.add('hidden');
        }

        /**
         * 2-Tier Keyless Reverse Geocoding for Exact GPS Coordinates
         * Tier 1: BigDataCloud Reverse Geocode Client
         * Tier 2: OpenStreetMap Nominatim
         * Tier 3: Clean Coordinate Label
         */
        async function reverseGeocode(lat, lon) {
            // Tier 1: BigDataCloud
            try {
                const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=en`;
                const data = await fetchWithTimeout(bdcUrl, 10000);
                const locality = (data.locality || '').trim();
                const city = (data.city || '').trim();
                const region = (data.principalSubdivision || '').trim();
                const country = (data.countryName || '').trim();

                if (locality || city) {
                    const distinct = locality && city && locality.toLowerCase() !== city.toLowerCase();
                    return {
                        name: locality || city,
                        admin1: [distinct ? city : '', region].filter(Boolean).join(', '),
                        country
                    };
                }
            } catch (e) {
                console.warn('BigDataCloud reverse geocode failed, trying Nominatim:', e);
            }

            // Tier 2: OpenStreetMap Nominatim
            try {
                const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=14&addressdetails=1`;
                const data = await fetchWithTimeout(nomUrl, 10000);
                const addr = data.address || {};
                const localName = (addr.suburb || addr.neighbourhood || addr.town || addr.village || addr.city || addr.county || '').trim();
                const city = (addr.city || addr.town || '').trim();
                const stateName = (addr.state || '').trim();
                const country = (addr.country || '').trim();

                if (localName) {
                    const distinct = city && localName.toLowerCase() !== city.toLowerCase();
                    return {
                        name: localName,
                        admin1: [distinct ? city : '', stateName].filter(Boolean).join(', '),
                        country
                    };
                }
            } catch (e) {
                console.warn('Nominatim reverse geocode failed, using coordinates:', e);
            }

            // Tier 3: Clean Coordinates Fallback
            return {
                name: formatCoordsCardinal(lat, lon),
                admin1: 'Exact GPS Coordinates',
                country: ''
            };
        }

        /**
         * Set Locating State on GPS Buttons
         */
        function setLocatingUI(active) {
            state.isLocating = active;
            const geoBtn = document.getElementById('geoBtn');
            const geoBtnMobile = document.getElementById('geoBtnMobile');
            const geoBtnText = document.getElementById('geoBtnText');
            const geoBtnMobileText = document.getElementById('geoBtnMobileText');

            geoBtn.disabled = active;
            geoBtnMobile.disabled = active;
            geoBtnText.textContent = active ? 'Locating GPS...' : 'My Location';
            geoBtnMobileText.textContent = active ? 'Locating GPS...' : 'Use My Location';
        }

        /**
         * High-Accuracy Fresh GPS Fix + Reverse Geocoding
         */
        function handleGeolocation() {
            if (state.isLocating) return;
            hideBanner();

            // Check Secure Context (file:// or content:// blocks GPS in browsers)
            if (!window.isSecureContext) {
                showBanner(
                    'GPS location requires HTTPS (such as GitHub Pages). Local files cannot access GPS directly.',
                    { showIpFallback: true, showRetry: false }
                );
                return;
            }

            if (!navigator.geolocation) {
                showBanner(
                    'Geolocation is not supported by this browser. You can use Approximate IP Location or search a city.',
                    { showIpFallback: true, showRetry: false }
                );
                return;
            }

            setLocatingUI(true);

            navigator.geolocation.getCurrentPosition(
                async (pos) => {
                    const lat = pos.coords.latitude;
                    const lon = pos.coords.longitude;
                    districtSort.fromGPS(lat, lon);
                    const accuracy = typeof pos.coords.accuracy === 'number' ? Math.round(pos.coords.accuracy) : null;

                    const place = await reverseGeocode(lat, lon);
                    setLocatingUI(false);

                    loadWeatherForCity({
                        name: place.name,
                        admin1: place.admin1,
                        country: place.country,
                        lat,
                        lon,
                        source: 'gps',
                        accuracy
                    });
                },
                (err) => {
                    setLocatingUI(false);
                    let msg = 'Unable to get your GPS location.';
                    if (err.code === 1) {
                        msg = 'Location permission denied. In Brave/Android, tap the lock icon in the address bar and allow Location, or use Approximate IP Location.';
                    } else if (err.code === 2) {
                        msg = 'GPS position unavailable. Make sure device Location/GPS is turned on, or use Approximate IP Location.';
                    } else if (err.code === 3) {
                        msg = 'GPS fix timed out. Try again outdoors or use Approximate IP Location.';
                    }
                    showBanner(msg, { showIpFallback: true, showRetry: true });
                },
                {
                    enableHighAccuracy: true,
                    timeout: 15000,
                    maximumAge: 0
                }
            );
        }

        /**
         * Optional Approximate IP Location Fallback (Keyless BigDataCloud)
         */
        async function handleIpFallback() {
            hideBanner();
            setLocatingUI(true);
            try {
                const data = await fetchWithTimeout('https://api.bigdatacloud.net/data/reverse-geocode-client?localityLanguage=en', 10000);
                if (typeof data.latitude !== 'number' || typeof data.longitude !== 'number') {
                    throw new Error('No IP coordinates returned');
                }
                const locality = (data.locality || '').trim();
                const city = (data.city || '').trim();
                const distinct = locality && city && locality.toLowerCase() !== city.toLowerCase();

                await loadWeatherForCity({
                    name: locality || city || formatCoordsCardinal(data.latitude, data.longitude),
                    admin1: [distinct ? city : '', data.principalSubdivision || ''].filter(Boolean).join(', '),
                    country: data.countryName || '',
                    lat: data.latitude,
                    lon: data.longitude,
                    source: 'ip',
                    accuracy: null
                });
            } catch (e) {
                console.error('IP location fallback error:', e);
                showBanner('Approximate IP location failed. Please search for your city manually.', { showIpFallback: false, showRetry: true });
            } finally {
                setLocatingUI(false);
            }
        }

        /**
         * Fetch Exact Coordinate Weather & Timezone from Open-Meteo
         */
        let forecastRequest = 0;
        let retryCity = null;
        const cacheKey = 'atmos_forecast_v1';
        function cachedForecast(url) {
            try {
                const records = JSON.parse(localStorage.getItem(cacheKey) || '[]');
                return records.find(r => r.url === url && Math.floor((r.saved + (r.data?.utc_offset_seconds || 0)*1000)/86400000) === Math.floor((Date.now() + (r.data?.utc_offset_seconds || 0)*1000)/86400000) && r.saved <= Date.now() && Date.now()-r.saved < 900000 && r.data?.current && r.data?.hourly?.time && r.data?.daily?.time);
            } catch { return null; }
        }
        function saveForecast(url, data, saved) {
            try {
                const records = JSON.parse(localStorage.getItem(cacheKey) || '[]');
                const recent = records.filter(r => r.url !== url && saved-r.saved < 900000).slice(0,7);
                localStorage.setItem(cacheKey, JSON.stringify([{url,data,saved},...recent]));
            } catch { /* Browsing with storage disabled still supports live forecasts. */ }
        }

        async function loadWeatherForCity(city, force = false) {
            const request = ++forecastRequest;
            retryCity = city;
            hideBanner();

            const skeleton = document.getElementById('loadingSkeleton');
            const mainContent = document.getElementById('mainContent');
            const refreshIcon = document.getElementById('refreshIcon');
            const refreshIconMobile = document.getElementById('refreshIconMobile');

            if (!state.weatherData) {
                skeleton.classList.remove('hidden');
                mainContent.classList.add('hidden');
            }
            refreshIcon.classList.add('spin');
            refreshIconMobile.classList.add('spin');

            const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(city.lat)}&longitude=${encodeURIComponent(city.lon)}&timezone=auto&past_days=1&forecast_days=7&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m&hourly=temperature_2m,weather_code,precipitation_probability,uv_index,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max`;

            try {
                const allowed = city.source === 'preset' || city.source === 'search';
                const hit = allowed && !force ? cachedForecast(url) : null;
                const data = hit ? hit.data : await fetchWithTimeout(url, 10000);
                if (request !== forecastRequest) return;
                if (!data?.current || !data.hourly?.time?.length || !data.daily?.time?.length) throw new Error('Incomplete forecast');
                const saved = hit ? hit.saved : Date.now();
                if (!hit && allowed) saveForecast(url,data,saved);
                state.currentCity = { ...city };
                const panel = document.getElementById('districtInfo');
                if (panel) {
                    const origin = JSON.parse(panel.dataset.place);
                    panel.hidden = origin.lat !== city.lat || origin.lon !== city.lon;
                }
                state.weatherData = splitDays(data);
                state.currentCity.timezone = data.timezone || 'UTC';
                state.currentCity.utcOffsetSeconds = data.utc_offset_seconds ?? 0;
                state.lastUpdated = new Date(saved);

                renderAll();
                skeleton.classList.add('hidden');
                mainContent.classList.remove('hidden');
            } catch (err) {
                if (request !== forecastRequest) return;
                console.error('Weather fetch error:', err);
                const isTimeout = err.name === 'AbortError';
                showBanner(
                    isTimeout
                        ? 'Weather request timed out after 10 seconds. Check your connection and retry.'
                        : 'Could not load live weather data. Please check your connection and retry.',
                    { showIpFallback: false, showRetry: true }
                );
                skeleton.classList.add('hidden');
                if (state.weatherData) mainContent.classList.remove('hidden');
            } finally {
                if (request !== forecastRequest) return;
                refreshIcon.classList.remove('spin');
                refreshIconMobile.classList.remove('spin');
            }
        }

        /**
         * Find Current Hour Index in Open-Meteo's hourly.time using API's exact data.current.time
         */
        function getCurrentHourIndex() {
            const data = state.weatherData;
            const hourlyTimes = data.hourly?.time || [];
            if (!hourlyTimes.length) return 0;

            // Primary: Match data.current.time (sliced to YYYY-MM-DDTHH:00)
            if (data.current && typeof data.current.time === 'string' && data.current.time.length >= 13) {
                const targetHour = `${data.current.time.slice(0, 13)}:00`;
                const exactIdx = hourlyTimes.indexOf(targetHour);
                if (exactIdx !== -1) return exactIdx;
                const gteIdx = hourlyTimes.findIndex(t => t >= targetHour);
                if (gteIdx !== -1) return gteIdx;
            }

            // Fallback: Intl.DateTimeFormat in data.timezone (never device local offset)
            try {
                const tz = data.timezone || 'UTC';
                const parts = new Intl.DateTimeFormat('en-CA', {
                    timeZone: tz,
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    hour12: false
                }).formatToParts(new Date());

                const y = parts.find(p => p.type === 'year').value;
                const m = parts.find(p => p.type === 'month').value;
                const d = parts.find(p => p.type === 'day').value;
                let hr = parts.find(p => p.type === 'hour').value;
                if (hr === '24') hr = '00';
                const prefix = `${y}-${m}-${d}T${hr}:00`;
                const idx = hourlyTimes.findIndex(t => t >= prefix);
                return idx === -1 ? 0 : idx;
            } catch (e) {
                return 0;
            }
        }

                // Use the selected city's calendar date. Keep the seven-day view anchored to today.
        function splitDays(data) {
            const day = data.current.time.slice(0,10);
            const i = data.daily.time.indexOf(day);
            if (i < 0) throw new Error('Forecast date missing');
            const yesterday = i ? {
                high:data.daily.temperature_2m_max[i-1],
                low:data.daily.temperature_2m_min[i-1]
            } : {};
            const slice = (series,start,end) => Object.fromEntries(Object.entries(series)
                .map(([k,v]) => [k,Array.isArray(v) ? v.slice(start,end) : v]));
            const start = data.hourly.time.findIndex(t=>t.slice(0,10)===day);
            return {...data,yesterday,daily:slice(data.daily,i,i+7),hourly:slice(data.hourly,Math.max(0,start))};
        }

        function todayPeak(data) {
            const day = data.daily.time[0];
            let peak = null;
            data.hourly.time.forEach((time,i)=>{
                const p = data.hourly.precipitation_probability?.[i];
                if (time.slice(0,10)!==day || time.slice(0,13)<data.current.time.slice(0,13)
                    || !Number.isFinite(p) || p<0 || p>100) return;
                if (!peak || p>peak.p) peak = {p,time};
            });
            return peak;
        }

        function dailyBrief(ta) {
            const d = state.weatherData;
            const peak = todayPeak(d);
            const snow = [71,73,75,77,85,86].includes(d.daily.weather_code[0]);
            const title = snow ? (ta?'இன்று மழை அல்லது பனி பெய்யுமா?':'Rain or snow today?') :
                (ta?'இன்று மழை பெய்யுமா?':'Will it rain today?');
            const outlook = !peak ? (ta?'தகவல் இல்லை':'Unavailable') :
                peak.p>=60 ? (ta?'அதிக வாய்ப்பு':'Likely') :
                peak.p>=30 ? (ta?'வாய்ப்பு உள்ளது':'Possible') : (ta?'குறைந்த வாய்ப்பு':'Unlikely');
            const time = peak && formatLocalTimeString(peak.time);
            const note = !peak ? (ta?'இன்றைய மணிநேரத் தகவல் இல்லை.':'No hourly estimates left for today.') :
                ta ? 'இனி இன்று அதிகபட்ச வாய்ப்பு '+peak.p+'% · '+time :
                'Highest hourly chance left today · '+peak.p+'% at '+time;
            const row = (label,a,b)=>{
                const diff = parseInt(formatTemp(b),10)-parseInt(formatTemp(a),10);
                const change = !Number.isFinite(diff) ? '—' : diff===0 ? (ta?'சமம்':'Same') :
                    (diff>0?'+':'−')+Math.abs(diff)+'°';
                return '<tr><th scope="row">'+label+'</th><td>'+formatTemp(a)+'</td><td><b>'+formatTemp(b)+'</b></td><td>'+change+'</td></tr>';
            };
            let box=document.getElementById('dayBrief');
            if (!box) {
                box=document.createElement('section');
                box.id='dayBrief';
                box.className='glass-card card-pad';
                document.getElementById('outlook').before(box);
                const style=document.createElement('style');
                style.textContent=`
                    #dayBrief{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.24fr);gap:24px;align-items:center}
                    #dayBrief h3{font-size:16px;line-height:1.5}
                    #dayBrief strong{font-size:clamp(22px,3vw,30px);display:block;margin:7px 0}
                    #dayBrief p{font-size:13px;line-height:1.55;opacity:.93}
                    #dayBrief table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums;margin:5px 0}
                    #dayBrief th,#dayBrief td{padding:6px 1px;text-align:right;border-bottom:1px solid #ffffff32}
                    #dayBrief th:first-child{text-align:left}
                    #dayBrief th{font-size:12px;font-weight:500}
                    #dayBrief td b{color:#ffebaa}
                    @media(max-width:720px){#dayBrief{grid-template-columns:minmax(0,1fr);gap:16px}#dayBrief th{font-size:clamp(10px,3vw,12px)}}
                `;
                document.head.append(style);
            }
            box.lang=outlookLang;
            box.innerHTML=`<div><h3>${title}</h3><strong>${outlook}</strong><p>${note}</p></div>
                <div><h3>${ta?'நேற்று மற்றும் இன்று':'Yesterday vs today'} · °${state.unit}</h3>
                <table><thead><tr><th>${ta?'வெப்பம்':'Temp'}</th><th>${ta?'நேற்று':'Yesterday'}</th><th>${ta?'இன்று':'Today'}</th><th>${ta?'மாற்றம்':'Change'}</th></tr></thead>
                <tbody>${row(ta?'அதிகம்':'High',d.yesterday.high,d.daily.temperature_2m_max[0])}
                ${row(ta?'குறைவு':'Low',d.yesterday.low,d.daily.temperature_2m_min[0])}</tbody></table>
                <p>${ta?'நேற்று மதிப்பீடு · இன்று முன்னறிவிப்பு':'Yesterday’s estimate · Today’s forecast'}</p></div>`;
        }

        let outlookLang = 'en';
        try { if (localStorage.getItem('atmos_outlook') === 'ta') outlookLang = 'ta'; } catch {}
        document.querySelectorAll('[data-lang]').forEach(button => button.addEventListener('click', () => {
            outlookLang = button.dataset.lang;
            try { localStorage.setItem('atmos_outlook',outlookLang); } catch {}
            renderOutlook();
        }));

        function renderOutlook() {
            const ta = outlookLang === 'ta';
            dailyBrief(ta);
            const el = id => document.getElementById(id);
            el('outlook').lang = outlookLang;
            document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.lang === outlookLang)));
            el('outlookTitle').textContent = ta ? 'மழை வாய்ப்பு · அடுத்த 12 மணி நேரம்' : 'Rain chance · Next 12 hours';
            const h = state.weatherData.hourly;
            const start = getCurrentHourIndex();
            const hours = h.time.slice(start,start+12).map((time,i) => {
                const value = h.precipitation_probability?.[start+i];
                return { time, chance: Number.isFinite(value) ? Math.max(0,Math.min(100,value)) : null };
            });
            const label = time => formatLocalTimeString(time).replace(':00 ', ' ');
            const valid = hours.filter(x => x.chance !== null);
            const peak = valid.reduce((best,x) => !best || x.chance > best.chance ? x : best, null);
            const summary = el('outlookSummary');
            const detail = el('outlookDetail');
            summary.textContent = ta ? 'மழை வாய்ப்புத் தகவல் கிடைக்கவில்லை.' : 'Precipitation forecast unavailable.';
            detail.textContent = '';
            if (peak) {
                const at = label(peak.time);
                summary.textContent = peak.chance === 0 && valid.length === 12
                    ? (ta ? 'அடுத்த 12 மணி நேரத்திலும் மழை வாய்ப்பு 0%.' : '0% chance of precipitation in each of the next 12 hours.')
                    : (ta ? at + ' மணிக்கு அதிகபட்ச மழை வாய்ப்பு ' + peak.chance + '%.' : 'Highest chance of precipitation at ' + at + ' · ' + peak.chance + '%');
                let best = null;
                for (let i=1; i<hours.length-1; i++) {
                    const a = hours[i], b = hours[i+1];
                    if (a.chance === null || b.chance === null) continue;
                    const high = Math.max(a.chance,b.chance);
                    if (!best || high < best.high) best = { high, time: a.time };
                }
                if (best && best.high < peak.chance) {
                    detail.textContent = ta ? label(best.time) + ' முதல் 2 மணி நேரத்திற்கு ஒவ்வொரு மணியிலும் மழை வாய்ப்பு ' + best.high + '% அல்லது குறைவு.' : 'Lower chance from ' + label(best.time) + ' for two hours, at most ' + best.high + '% each hour.';
                }
                if (valid.length < hours.length) detail.textContent += ta ? ' சில நேரங்களுக்குத் தகவல் இல்லை.' : ' Some hours have no forecast.';
            }
            el('outlookChart').replaceChildren(...hours.map(x => {
                const li = document.createElement('li');
                const bar = document.createElement('i');
                const fill = document.createElement('span');
                fill.style.height = (x.chance ?? 0) + '%';
                bar.append(fill);
                const time = document.createElement('small');
                time.textContent = label(x.time);
                li.append(x.chance === null ? '—' : x.chance + '%',bar,time);
                return li;
            }));
        }

        function renderAll() {
            if (!state.weatherData) return;
            renderQuickCities();
            renderHeroAndMetrics();
            renderOutlook();
            if (!document.getElementById('districtInfo')) document.title = state.currentCity.name + ' Weather Today | Hourly Rain Chance & 7-Day Forecast · Atmos';
            startLiveClock();
            renderHourlyForecast();
            renderDailyForecast();
            updateUnitAndTimeButtons();
        }

        function renderHeroAndMetrics() {
            const data = state.weatherData;
            const cur = data.current;
            const daily = data.daily;
            const isDay = cur.is_day === 1;
            const wmo = interpretWMO(cur.weather_code);
            const curHourIdx = getCurrentHourIndex();

            updateAtmosphericBackground(wmo.category, isDay);

            // City Name & Region
            document.getElementById('cityName').textContent = state.currentCity.name;
            const regionParts = [state.currentCity.admin1, state.currentCity.country].filter(Boolean);
            document.getElementById('cityRegion').textContent = regionParts.join(', ') || formatCoordsCardinal(state.currentCity.lat, state.currentCity.lon);

            // Coordinates & Source/Accuracy Verification Pill
            document.getElementById('coordPill').textContent = `${state.currentCity.lat.toFixed(4)}°, ${state.currentCity.lon.toFixed(4)}°`;
            const sourcePill = document.getElementById('sourcePill');
            if (state.currentCity.source === 'gps') {
                sourcePill.className = 'loc-pill gps';
                sourcePill.textContent = state.currentCity.accuracy != null
                    ? `GPS (±${state.currentCity.accuracy}m)`
                    : 'GPS';
            } else if (state.currentCity.source === 'ip') {
                sourcePill.className = 'loc-pill ip';
                sourcePill.textContent = 'Approx. IP';
            } else {
                sourcePill.className = 'loc-pill hidden';
            }

            // Pin Button State
            const isPinned = state.savedCities.some(
                c => Math.abs(c.lat - state.currentCity.lat) < 0.05 && Math.abs(c.lon - state.currentCity.lon) < 0.05
            );
            document.getElementById('pinText').textContent = isPinned ? 'Pinned' : 'Pin';
            document.getElementById('pinIcon').setAttribute('fill', isPinned ? 'currentColor' : 'none');

            // Last Updated
            if (state.lastUpdated) {
                const timeStr = state.lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                document.getElementById('lastUpdatedText').textContent = `Updated ${timeStr}`;
            }

            // Hero Weather
            document.getElementById('heroWeatherIcon').innerHTML = getWeatherSVG(wmo.icon, isDay);
            document.getElementById('currentTemp').textContent = formatTemp(cur.temperature_2m);
            document.getElementById('weatherCondition').textContent = wmo.label;
            document.getElementById('feelsLikeTemp').textContent = formatTemp(cur.apparent_temperature);
            document.getElementById('highLowTemp').textContent = `${formatTemp(daily.temperature_2m_max[0])} / ${formatTemp(daily.temperature_2m_min[0])}`;
            document.getElementById('currentPrecip').textContent = `${cur.precipitation} mm`;

            // Day / Night Badge
            const badge = document.getElementById('dayNightBadge');
            if (isDay) {
                badge.className = 'day-badge is-day';
                badge.innerHTML = `<span class="dot" style="background:#fcd34d;"></span> Daytime`;
            } else {
                badge.className = 'day-badge is-night';
                badge.innerHTML = `<span class="dot" style="background:#a5b4fc;"></span> Nighttime`;
            }

            // 6 Metrics
            const hum = cur.relative_humidity_2m;
            document.getElementById('metricHumidity').textContent = `${hum}%`;
            document.getElementById('metricHumidityDesc').textContent = hum > 70 ? 'Humid' : hum < 35 ? 'Dry' : 'Comfortable';

            const windSpeed = Math.round(cur.wind_speed_10m);
            const windCompass = degToCompass(cur.wind_direction_10m);
            document.getElementById('metricWind').textContent = `${windSpeed} km/h`;
            document.getElementById('metricWindDir').textContent = `Direction: ${windCompass} (${Math.round(cur.wind_direction_10m)}°)`;

            // Current hour UV index (with daily max fallback)
            const curUv = data.hourly?.uv_index?.[curHourIdx];
            const uvVal = typeof curUv === 'number' ? curUv : daily.uv_index_max[0];
            document.getElementById('metricUV').textContent = uvVal !== undefined ? uvVal.toFixed(1) : '--';
            document.getElementById('metricUVLabel').textContent = uvVal !== undefined ? getUVLabel(uvVal) : '--';

            document.getElementById('metricPressure').textContent = `${Math.round(cur.surface_pressure)}`;

            const clouds = cur.cloud_cover;
            document.getElementById('metricClouds').textContent = `${clouds}%`;
            document.getElementById('metricCloudsDesc').textContent = clouds < 20 ? 'Clear skies' : clouds < 60 ? 'Partly cloudy' : 'Overcast';

            document.getElementById('metricSunrise').textContent = formatLocalTimeString(daily.sunrise[0]);
            document.getElementById('metricSunset').textContent = formatLocalTimeString(daily.sunset[0]);
        }

        function formatLocalTimeString(isoStr) {
            if (!isoStr || !isoStr.includes('T')) return '--:--';
            const [hStr, mStr] = isoStr.split('T')[1].split(':');
            let h = parseInt(hStr, 10);
            if (state.timeFormat === '24') {
                return `${String(h).padStart(2, '0')}:${mStr}`;
            }
            const period = h >= 12 ? 'PM' : 'AM';
            h = h % 12 || 12;
            return `${h}:${mStr} ${period}`;
        }

        function formatUtcOffsetFromSeconds(seconds) {
            if (typeof seconds !== 'number') return 'UTC';
            const sign = seconds >= 0 ? '+' : '-';
            const abs = Math.abs(seconds);
            const h = Math.floor(abs / 3600);
            const m = Math.floor((abs % 3600) / 60);
            return m > 0 ? `UTC${sign}${h}:${String(m).padStart(2, '0')}` : `UTC${sign}${h}`;
        }

        function startLiveClock() {
            if (state.clockTimer) clearInterval(state.clockTimer);

            const tz = state.weatherData.timezone || 'UTC';
            document.getElementById('timezoneName').textContent = tz.replace(/_/g, ' ');
            document.getElementById('utcOffset').textContent = formatUtcOffsetFromSeconds(state.weatherData.utc_offset_seconds);

            const updateClock = () => {
                const now = new Date();
                const is12h = state.timeFormat === '12';
                try {
                    const timeParts = new Intl.DateTimeFormat('en-US', {
                        timeZone: tz,
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                        hour12: is12h
                    }).formatToParts(now);

                    const hour = timeParts.find(p => p.type === 'hour')?.value || '00';
                    const minute = timeParts.find(p => p.type === 'minute')?.value || '00';
                    const second = timeParts.find(p => p.type === 'second')?.value || '00';
                    const dayPeriod = timeParts.find(p => p.type === 'dayPeriod')?.value || '';

                    document.getElementById('liveClockTime').textContent = `${hour}:${minute}:${second}`;
                    document.getElementById('liveClockPeriod').textContent = is12h ? dayPeriod : '';

                    document.getElementById('liveClockDate').textContent = new Intl.DateTimeFormat('en-US', {
                        timeZone: tz,
                        weekday: 'long',
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric'
                    }).format(now);
                } catch (e) {
                    console.warn('Clock formatting error:', e);
                }
            };

            updateClock();
            state.clockTimer = setInterval(updateClock, 1000);
        }

        function renderHourlyForecast() {
            const container = document.getElementById('hourlyContainer');
            const hourly = state.weatherData.hourly;
            const startIndex = getCurrentHourIndex();
            const sliceEnd = Math.min(startIndex + 24, hourly.time.length);
            let html = '';

            for (let i = startIndex; i < sliceEnd; i++) {
                const isoTime = hourly.time[i];
                const isDayHour = hourly.is_day ? hourly.is_day[i] === 1 : (parseInt(isoTime.split('T')[1].split(':')[0], 10) >= 6 && parseInt(isoTime.split('T')[1].split(':')[0], 10) < 19);
                const wmo = interpretWMO(hourly.weather_code[i]);
                const temp = formatTemp(hourly.temperature_2m[i]);
                const precipProb = hourly.precipitation_probability[i] ?? 0;
                const label = i === startIndex ? 'Now' : formatLocalTimeString(isoTime).replace(':00', '');

                html += `
                    <div class="hour-card snap-item ${i === startIndex ? 'now' : ''}">
                        <span class="hour-label">${label}</span>
                        <div class="hour-icon">${getWeatherSVG(wmo.icon, isDayHour)}</div>
                        <span class="hour-temp tabular-nums">${temp}</span>
                        <span class="hour-precip">
                            <svg width="11" height="11" fill="currentColor" viewBox="0 0 20 20">
                                <path d="M10 2.5C10 2.5 5 8.5 5 12a5 5 0 0010 0c0-3.5-5-9.5-5-9.5z"/>
                            </svg>
                            ${precipProb}%
                        </span>
                    </div>
                `;
            }

            container.innerHTML = html;
        }

        function renderDailyForecast() {
            const container = document.getElementById('dailyContainer');
            const daily = state.weatherData.daily;

            const weekMin = Math.min(...daily.temperature_2m_min);
            const weekMax = Math.max(...daily.temperature_2m_max);
            const totalRange = Math.max(weekMax - weekMin, 1);

            let html = '';
            for (let i = 0; i < daily.time.length; i++) {
                const dateObj = new Date(daily.time[i] + 'T12:00:00');
                const dayName = i === 0 ? 'Today' : dateObj.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
                const wmo = interpretWMO(daily.weather_code[i]);
                const minT = daily.temperature_2m_min[i];
                const maxT = daily.temperature_2m_max[i];
                const uv = daily.uv_index_max[i];

                const leftPct = ((minT - weekMin) / totalRange) * 100;
                const widthPct = Math.max(((maxT - minT) / totalRange) * 100, 8);

                html += `
                    <div class="daily-row">
                        <div class="daily-day">
                            <p class="daily-day-name truncate">${dayName}</p>
                            <p class="daily-cond truncate">${wmo.label}</p>
                        </div>
                        <div class="daily-mid">
                            <div class="daily-icon">${getWeatherSVG(wmo.icon, true)}</div>
                            <span class="daily-uv">UV ${uv !== undefined ? uv.toFixed(0) : '-'}</span>
                        </div>
                        <div class="daily-range">
                            <span class="daily-min tabular-nums">${formatTemp(minT)}</span>
                            <div class="range-track">
                                <div class="range-fill" style="left:${leftPct}%; width:${widthPct}%;"></div>
                            </div>
                            <span class="daily-max tabular-nums">${formatTemp(maxT)}</span>
                        </div>
                    </div>
                `;
            }

            container.innerHTML = html;
        }

        function renderQuickCities() {
            const bar = document.getElementById('quickCitiesBar');
            bar.innerHTML = state.savedCities.map((city, idx) => {
                const isActive = Math.abs(city.lat - state.currentCity.lat) < 0.05 && Math.abs(city.lon - state.currentCity.lon) < 0.05;
                return `<button type="button" data-city-index="${idx}" class="city-chip snap-item ${isActive ? 'active' : 'glass-pill'}">${city.name}</button>`;
            }).join('');

            bar.querySelectorAll('.city-chip').forEach(btn => {
                btn.addEventListener('click', () => {
                    const idx = parseInt(btn.getAttribute('data-city-index'), 10);
                    loadWeatherForCity(state.savedCities[idx]);
                });
            });
        }

        function togglePinCurrentCity() {
            const idx = state.savedCities.findIndex(
                c => Math.abs(c.lat - state.currentCity.lat) < 0.05 && Math.abs(c.lon - state.currentCity.lon) < 0.05
            );
            if (idx > -1) {
                if (state.savedCities.length > 1) state.savedCities.splice(idx, 1);
            } else {
                state.savedCities.unshift({ ...state.currentCity, source: 'preset' });
            }
            persistSavedCities();
            renderQuickCities();
            renderHeroAndMetrics();
        }

        async function searchCities(query) {
            const dropdown = document.getElementById('searchDropdown');
            const spinner = document.getElementById('searchSpinner');

            if (query.trim().length < 2) {
                dropdown.classList.add('hidden');
                return;
            }

            spinner.classList.remove('hidden');
            try {
                const data = await fetchWithTimeout(
                    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=en&format=json`,
                    10000
                );

                if (!data.results || data.results.length === 0) {
                    dropdown.innerHTML = `<div style="padding:14px 16px; font-size:0.875rem; color:rgba(255,255,255,0.65);">No cities found for "${query}"</div>`;
                    dropdown.classList.remove('hidden');
                    return;
                }

                dropdown.innerHTML = data.results.map((item, idx) => `
                    <button type="button" class="search-item" data-result-idx="${idx}">
                        <div style="min-width:0;">
                            <div class="truncate" style="font-size:0.9rem; font-weight:600;">${item.name}</div>
                            <div class="truncate" style="font-size:0.75rem; color:rgba(255,255,255,0.65);">${[item.admin1, item.country].filter(Boolean).join(', ')}</div>
                        </div>
                        <span style="font-size:0.7rem; font-family:monospace; color:rgba(255,255,255,0.5); flex-shrink:0;">${item.latitude.toFixed(2)}, ${item.longitude.toFixed(2)}</span>
                    </button>
                `).join('');

                dropdown.classList.remove('hidden');

                dropdown.querySelectorAll('button[data-result-idx]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const chosen = data.results[parseInt(btn.getAttribute('data-result-idx'), 10)];
                        dropdown.classList.add('hidden');
                        document.getElementById('citySearchInput').value = '';
                        document.getElementById('clearSearchBtn').classList.add('hidden');
                        loadWeatherForCity({
                            name: chosen.name,
                            country: chosen.country || '',
                            admin1: chosen.admin1 || '',
                            lat: chosen.latitude,
                            lon: chosen.longitude,
                            source: 'search'
                        });
                    });
                });
            } catch (err) {
                console.error('Search error:', err);
                dropdown.innerHTML = `<div style="padding:14px 16px; font-size:0.875rem; color:#fda4af;">Search unavailable. Please try again.</div>`;
                dropdown.classList.remove('hidden');
            } finally {
                spinner.classList.add('hidden');
            }
        }

        function updateUnitAndTimeButtons() {
            document.getElementById('unitC').classList.toggle('active', state.unit === 'C');
            document.getElementById('unitF').classList.toggle('active', state.unit === 'F');
            document.getElementById('unitToggleMobile').textContent = `°${state.unit}`;

            document.getElementById('time12').classList.toggle('active', state.timeFormat === '12');
            document.getElementById('time24').classList.toggle('active', state.timeFormat === '24');
            document.getElementById('timeToggleMobile').textContent = `${state.timeFormat}h`;
        }

        function setUnit(unit) {
            state.unit = unit;
            safeStorage.set('atmos_unit', unit);
            renderAll();
        }

        function setTimeFormat(fmt) {
            state.timeFormat = fmt;
            safeStorage.set('atmos_timeFormat', fmt);
            renderAll();
        }

        function initEventListeners() {
            const searchInput = document.getElementById('citySearchInput');
            const clearSearchBtn = document.getElementById('clearSearchBtn');

            searchInput.addEventListener('input', (e) => {
                const val = e.target.value;
                clearSearchBtn.classList.toggle('hidden', val.length === 0);
                clearTimeout(state.searchDebounce);
                state.searchDebounce = setTimeout(() => searchCities(val), 300);
            });

            clearSearchBtn.addEventListener('click', () => {
                searchInput.value = '';
                clearSearchBtn.classList.add('hidden');
                document.getElementById('searchDropdown').classList.add('hidden');
                searchInput.focus();
            });

            document.addEventListener('click', (e) => {
                const dropdown = document.getElementById('searchDropdown');
                if (!searchInput.contains(e.target) && !dropdown.contains(e.target)) {
                    dropdown.classList.add('hidden');
                }
            });

            document.getElementById('unitC').addEventListener('click', () => setUnit('C'));
            document.getElementById('unitF').addEventListener('click', () => setUnit('F'));
            document.getElementById('unitToggleMobile').addEventListener('click', () => setUnit(state.unit === 'C' ? 'F' : 'C'));

            document.getElementById('time12').addEventListener('click', () => setTimeFormat('12'));
            document.getElementById('time24').addEventListener('click', () => setTimeFormat('24'));
            document.getElementById('timeToggleMobile').addEventListener('click', () => setTimeFormat(state.timeFormat === '12' ? '24' : '12'));

            document.getElementById('geoBtn').addEventListener('click', handleGeolocation);
            document.getElementById('geoBtnMobile').addEventListener('click', handleGeolocation);
            document.getElementById('refreshBtn').addEventListener('click', () => loadWeatherForCity(state.currentCity, true));
            document.getElementById('refreshBtnMobile').addEventListener('click', () => loadWeatherForCity(state.currentCity, true));
            document.getElementById('pinCityBtn').addEventListener('click', togglePinCurrentCity);

            document.getElementById('ipFallbackBtn').addEventListener('click', handleIpFallback);
            document.getElementById('retryBannerBtn').addEventListener('click', () => loadWeatherForCity(retryCity || state.currentCity, true));
            document.getElementById('closeBannerBtn').addEventListener('click', hideBanner);
        }

        window.addEventListener('DOMContentLoaded', () => {
            initEventListeners();
            updateUnitAndTimeButtons();
            renderQuickCities();
            const district = document.getElementById('districtInfo');
            const first = district
                ? districtStart(district, document.getElementById('otherTown'), new URL(location.href))
                : DEFAULT_CITIES[0];
            state.currentCity = first;
            loadWeatherForCity(first);
        });
    
        // Approximate forecast points for the alternate town on each district page.
        const townPoints = {
            Jayankondam:[11.212,79.364], Mamallapuram:[12.62,80.194],
            Velachery:[12.981,80.219], Pollachi:[10.66,77.008],
            Chidambaram:[11.399,79.694], Hogenakkal:[12.118,77.773],
            Kodaikanal:[10.239,77.49], Gobichettipalayam:[11.455,77.443],
            Ulundurpet:[11.692,79.292], Sriperumbudur:[12.968,79.942],
            Kanyakumari:[8.088,77.539], Kulithalai:[10.935,78.415],
            Hosur:[12.74,77.825], Melur:[10.032,78.339],
            Sirkazhi:[11.24,79.737], Velankanni:[10.681,79.85],
            Tiruchengode:[11.379,77.895], Coonoor:[11.354,76.796],
            Kunnam:[11.23,79.036], Aranthangi:[10.173,78.991],
            Rameswaram:[9.288,79.313], Arakkonam:[13.085,79.671],
            Yercaud:[11.776,78.209], Karaikudi:[10.073,78.78],
            Courtallam:[8.932,77.277], Kumbakonam:[10.961,79.388],
            Cumbum:[9.736,77.281], Ponneri:[13.337,80.194],
            Mannargudi:[10.666,79.45], Tiruchendur:[8.497,78.12],
            Srirangam:[10.862,78.69], Ambasamudram:[8.704,77.452],
            Yelagiri:[12.58,78.64], Udumalaipettai:[10.586,77.247],
            Arani:[12.668,79.286], Katpadi:[12.97,79.145],
            Gingee:[12.252,79.418], Sivakasi:[9.454,77.802]
        };

        function compactDistrictHeader(panel,link) {
            const picker = document.getElementById('districts');
            const note = link.parentElement;
            if (!picker || !note) return;
            const bar = document.createElement('div');
            bar.className = 'district-bar';
            panel.before(bar);
            bar.append(panel,picker);
            const titles = document.createElement('div');
            const info = document.createElement('details');
            const label = document.createElement('summary');
            label.textContent = 'ⓘ';
            label.setAttribute('aria-label','Forecast area');
            label.title = 'Forecast area';
            info.append(label);
            titles.append(panel.querySelector('h1'),panel.querySelector('p[lang="ta"]'));
            link.removeAttribute('style');
            link.className = 'town-shortcut';
            link.setAttribute('aria-label',link.textContent);
            link.textContent = link.textContent.replace(/^View /,'').replace(/ weather$/,'') + ' →';
            panel.append(titles,info,link);
            info.append(note);
            picker.querySelector('summary').textContent = 'Tamil Nadu';
            picker.querySelector('summary').setAttribute('aria-label','Tamil Nadu districts');
            const style = document.createElement('style');
            style.textContent = `
            .district-bar{display:flex;width:fit-content;max-width:100%;align-items:center;flex-wrap:wrap;gap:8px;margin:10px 0 14px;padding:8px 12px;border-radius:17px;background:#0c3156d9;border:1px solid #c9ebff38}
            .district-bar .districts{background:none;border:0;margin:0;padding:0;box-shadow:none;transform:none;backdrop-filter:none;min-width:0}
            .district-bar #districtInfo:not([hidden]){display:flex;align-items:center;gap:8px;flex:0 1 auto}
            .district-bar h1{font-size:clamp(17px,2vw,21px);line-height:1.3}
            .district-bar p{font-size:13px;color:#d4e6f6;margin:2px 0 0;line-height:1.5}
            .district-bar #districtInfo>div{min-width:0}
            .district-bar #districtInfo summary{font:20px system-ui;list-style:none;display:grid;place-items:center;height:40px;width:36px;color:#bfeaff}
            .district-bar summary::-webkit-details-marker{display:none}
            .district-bar #districtInfo details[open]{flex:1 1 100%;order:4;display:flex;align-items:center}
            .district-bar #districtInfo:has(details[open]){flex-wrap:wrap}
            .district-bar #districtInfo details[open] summary{float:left}
            .district-bar #districtInfo a,.district-bar #districts>summary{display:flex;align-items:center;justify-content:center;min-height:40px;margin:0;padding:7px 14px;font-size:14px;font-weight:600;border:1px solid #ffffff40;border-radius:22px;background:#ffffff13;text-decoration:none;line-height:1.35}
            .district-bar #districts>summary{background:#d9f4ff;color:#103453;gap:10px;width:fit-content}
            .district-bar #districts>summary:after{content:'';width:7px;height:7px;border:solid currentColor;border-width:0 2px 2px 0;transform:translateY(-2px) rotate(45deg)}
            .district-bar #districts[open]>summary:after{transform:translateY(2px) rotate(225deg)}
            .district-bar:has(#districts[open]){width:100%}
            .district-bar #districts[open]{flex-basis:100%}
            .district-bar #districtInfo a{flex-shrink:0}
            .district-bar #districtInfo details[open] p{max-width:58ch}
            .district-bar #districtInfo[hidden]{display:none}
            .district-bar #districtInfo a:hover{background:#ffffff30}
            @media(max-width:760px){
              .district-bar{padding:10px 12px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px}
              .district-bar #districtInfo:not([hidden]){display:contents}
              .district-bar #districtInfo>div{grid-row:1;grid-column:1/-1;padding-right:40px}
              .district-bar #districtInfo details{grid-row:1;grid-column:2;justify-self:end}
              .district-bar #districtInfo details[open]{grid-row:2;grid-column:1/-1;justify-self:stretch}
              .district-bar #districtInfo a{margin:0;overflow-wrap:anywhere}
              .district-bar #districtInfo:has(details[open])>div{padding-right:0}
              .district-bar #districtInfo[hidden]+#districts{justify-self:start}
              .district-bar #districtInfo a,.district-bar #districts>summary{font-size:13px;padding:6px 9px;min-height:44px}
              .district-bar #districts[open],.district-bar #districtInfo[hidden]+#districts{grid-column:1/-1}
            }`;
            document.head.append(style);
        }

        function districtStart(panel, button, url) {
            const centre = JSON.parse(panel.dataset.place);
            const name = button?.dataset.town;
            if (!Object.hasOwn(townPoints, name)) return centre;
            const slug = name.toLowerCase();
            const townView = url.searchParams.get('town') === slug;
            const link = document.createElement('a');
            link.style.cssText = 'display:inline-block;padding:0;background:none;text-decoration:underline;text-underline-offset:3px';
            if (townView) url.searchParams.delete('town');
            else url.searchParams.set('town',slug);
            link.href = url.href;
            link.textContent = 'View ' + (townView ? centre.name : name) + ' weather';
            button.replaceWith(link);
            if (!townView) { compactDistrictHeader(panel,link); return centre; }

            const [lat,lon] = townPoints[name];
            const town = {...centre,name,lat,lon};
            panel.dataset.place = JSON.stringify(town);
            panel.querySelector('h1').textContent = name + ' weather today';
            link.parentElement.replaceChildren('Forecast for ' + name + ', Tamil Nadu. ',link);
            document.title = name + ' Weather Today | Hourly Rain & 7-Day Forecast · Atmos';
            compactDistrictHeader(panel,link);
            return town;
        }

const districtCentres = {
  "ariyalur.html": [
    11.14,
    79.08
  ],
  "chengalpattu.html": [
    12.69,
    79.98
  ],
  "chennai.html": [
    13.0827,
    80.2707
  ],
  "coimbatore.html": [
    11.0168,
    76.9558
  ],
  "cuddalore.html": [
    11.745,
    79.768
  ],
  "dharmapuri.html": [
    12.122,
    78.158
  ],
  "dindigul.html": [
    10.367,
    77.98
  ],
  "erode.html": [
    11.342,
    77.728
  ],
  "kallakurichi.html": [
    11.738,
    78.96
  ],
  "kancheepuram.html": [
    12.835,
    79.704
  ],
  "kanyakumari.html": [
    8.18,
    77.412
  ],
  "karur.html": [
    10.96,
    78.077
  ],
  "krishnagiri.html": [
    12.52,
    78.214
  ],
  "madurai.html": [
    9.925,
    78.12
  ],
  "mayiladuthurai.html": [
    11.102,
    79.652
  ],
  "nagapattinam.html": [
    10.767,
    79.843
  ],
  "namakkal.html": [
    11.219,
    78.167
  ],
  "nilgiris.html": [
    11.41,
    76.695
  ],
  "perambalur.html": [
    11.234,
    78.88
  ],
  "pudukkottai.html": [
    10.38,
    78.82
  ],
  "ramanathapuram.html": [
    9.37,
    78.83
  ],
  "ranipet.html": [
    12.925,
    79.333
  ],
  "salem.html": [
    11.665,
    78.146
  ],
  "sivaganga.html": [
    9.844,
    78.48
  ],
  "tenkasi.html": [
    8.96,
    77.315
  ],
  "thanjavur.html": [
    10.787,
    79.137
  ],
  "theni.html": [
    10.01,
    77.477
  ],
  "thiruvallur.html": [
    13.144,
    79.907
  ],
  "thiruvarur.html": [
    10.773,
    79.637
  ],
  "thoothukudi.html": [
    8.765,
    78.134
  ],
  "tiruchirappalli.html": [
    10.79,
    78.705
  ],
  "tirunelveli.html": [
    8.727,
    77.695
  ],
  "tirupathur.html": [
    12.496,
    78.57
  ],
  "tiruppur.html": [
    11.108,
    77.341
  ],
  "tiruvannamalai.html": [
    12.225,
    79.074
  ],
  "vellore.html": [
    12.9165,
    79.1325
  ],
  "viluppuram.html": [
    11.94,
    79.49
  ],
  "virudhunagar.html": [
    9.586,
    77.957
  ]
};
function districtKm(lat,lon,[y,x]) {
    const r = Math.PI/180;
    const h = Math.sin((y-lat)*r/2)**2 + Math.cos(lat*r)*Math.cos(y*r)*Math.sin((x-lon)*r/2)**2;
    return 12742*Math.asin(Math.sqrt(Math.min(1,h)));
}

const districtSort = (() => {
    const box = document.getElementById('districts');
    if (!document.getElementById('districtInfo')) {
        box.style.width='fit-content';
        box.style.maxWidth='100%';
        box.addEventListener('toggle',()=>{box.style.width=box.open?'100%':'fit-content';});
    }
    const nav = box.querySelector('nav');
    const links = Array.from(nav.querySelectorAll('a'));
    const controls = document.createElement('div');
    controls.innerHTML = '<div class="sort-row" role="group" aria-label="Sort districts"><button type="button" aria-pressed="false">Nearest first</button><button type="button" aria-pressed="true">A–Z</button></div><p class="sort-note" role="status"></p>';
    nav.before(controls);
    const [near,alpha] = controls.querySelectorAll('button');
    const note = controls.querySelector('p');
    const hint = 'Use your location to see the closest districts first.';
    note.textContent = hint;
    let sequence = 0;
    function show(origin, message) {
        sequence++;
        near.disabled = false;
        near.setAttribute('aria-pressed',String(!!origin));
        alpha.setAttribute('aria-pressed',String(!origin));
        note.textContent = message;
        const items = links.map(link => ({
            link, km: origin ? districtKm(...origin,districtCentres[link.getAttribute('href')]) : 0
        }));
        if (origin) items.sort((a,b) => a.km-b.km);
        items.forEach(({link,km},i) => {
            link.querySelector('.km')?.remove();
            link.classList.toggle('closest',!!origin && i===0);
            if (origin) {
                const distance = document.createElement('span');
                distance.className = 'km';
                distance.textContent = (i===0?'Closest · ':'') + (km<1?'<1':Math.round(km))+' km';
                link.append(distance);
            }
            nav.append(link);
        });
    }
    function fromGPS(lat,lon) {
        show([lat,lon],'Approximate straight-line distances from you to each district’s forecast town.');
    }
    function locate() {
        const id = ++sequence;
        near.disabled = true;
        note.textContent = 'Finding your location…';
        const fail = err => {
            if (id===sequence) show(null,err?.code===1
                ? 'Location blocked. Allow location in your browser to sort by distance.'
                : 'Location unavailable. Showing districts A–Z. Try again later.');
        };
        try {
            navigator.geolocation.getCurrentPosition(({coords}) => {
                if (id===sequence) fromGPS(coords.latitude,coords.longitude);
            },fail,{timeout:10000,maximumAge:120000});
        } catch { fail(); }
    }
    near.onclick = locate;
    alpha.onclick = () => show(null,hint);
    box.addEventListener('toggle',async () => {
        if (!box.open || sequence) return;
        try {
            const p = await navigator.permissions.query({name:'geolocation'});
            if (box.open && !sequence && p.state==='granted') locate();
        } catch { /* Browsers without permission queries use the button. */ }
    });
    return {fromGPS};
})();
