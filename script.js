let mainClockInterval = null;
let userClockInterval = null;
let suggestionDebounce = null;
let suggestionItems = [];
let activeSuggestionIndex = -1;
let countriesCache = null;

const searchInput = document.querySelector(".search-bar");
const suggestionsBox = document.getElementById("search-suggestions");

function getLocalTimeParts(timezoneOffset) {
    const localTime = new Date(Date.now() + timezoneOffset * 1000);
    const hours = localTime.getUTCHours().toString().padStart(2, "0");
    const minutes = localTime.getUTCMinutes().toString().padStart(2, "0");
    const seconds = localTime.getUTCSeconds().toString().padStart(2, "0");
    return { hours, minutes, seconds };
}

function getLocalTime(timezoneOffset) {
    const { hours, minutes, seconds } = getLocalTimeParts(timezoneOffset);
    return `${hours}:${minutes}:${seconds}`;
}

function startClock(selector, timezoneOffset, intervalStoreName) {
    if (intervalStoreName === "main" && mainClockInterval) {
        clearInterval(mainClockInterval);
    }
    if (intervalStoreName === "user" && userClockInterval) {
        clearInterval(userClockInterval);
    }

    const render = () => {
        const element = document.querySelector(selector);
        if (!element) return;
        element.innerText = `Local Time: ${getLocalTime(timezoneOffset)}`;
    };

    render();
    const intervalId = setInterval(render, 1000);

    if (intervalStoreName === "main") {
        mainClockInterval = intervalId;
    } else {
        userClockInterval = intervalId;
    }
}

function animateUpdate(selector) {
    const element = document.querySelector(selector);
    if (!element) return;
    element.classList.remove("weather-updated");
    void element.offsetWidth;
    element.classList.add("weather-updated");
}

function setLoading(selector, isLoading) {
    const element = document.querySelector(selector);
    if (!element) return;
    element.classList.toggle("loading", isLoading);
}

function pulseBackground() {
    document.body.classList.remove("bg-refresh");
    void document.body.offsetWidth;
    document.body.classList.add("bg-refresh");
}

function showBackgroundVideo(videoUrl) {
    const bgVideo = document.getElementById("bg-video");
    if (!bgVideo) return;

    if (bgVideo.getAttribute("src") !== videoUrl) {
        bgVideo.setAttribute("src", videoUrl);
    }

    bgVideo.classList.add("is-visible");
    bgVideo.play().catch(() => {
        // Browser may block autoplay in some cases.
    });
}

function hideBackgroundVideo() {
    const bgVideo = document.getElementById("bg-video");
    if (!bgVideo) return;
    bgVideo.classList.remove("is-visible");
}

function applyWeatherAnimation(weatherMain, iconCode, temperatureCelsius) {
    const weatherClasses = ["weather-sunny", "weather-cloudy", "weather-rainy", "weather-snowy"];
    document.body.classList.remove(...weatherClasses);

    const main = (weatherMain || "").toLowerCase();
    const isNight = (iconCode || "").endsWith("n");
    const isFreezing = Number(temperatureCelsius) < 0;

    if (isFreezing) {
        document.body.classList.add("weather-snowy");
        return;
    }

    if (main.includes("rain") || main.includes("drizzle") || main.includes("thunderstorm")) {
        document.body.classList.add("weather-rainy");
        return;
    }

    if (main.includes("snow")) {
        document.body.classList.add("weather-snowy");
        return;
    }

    if (main.includes("cloud") || main.includes("mist") || main.includes("haze") || main.includes("fog")) {
        document.body.classList.add("weather-cloudy");
        return;
    }

    if (main.includes("clear") && !isNight) {
        document.body.classList.add("weather-sunny");
        return;
    }

    document.body.classList.add("weather-cloudy");
}

function normalizeText(value) {
    return (value || "").toLowerCase().replace(/[^a-z\s]/g, "").trim();
}

function levenshtein(a, b) {
    const s = normalizeText(a);
    const t = normalizeText(b);
    if (!s.length) return t.length;
    if (!t.length) return s.length;

    const dp = Array.from({ length: s.length + 1 }, () => new Array(t.length + 1).fill(0));
    for (let i = 0; i <= s.length; i += 1) dp[i][0] = i;
    for (let j = 0; j <= t.length; j += 1) dp[0][j] = j;

    for (let i = 1; i <= s.length; i += 1) {
        for (let j = 1; j <= t.length; j += 1) {
            const cost = s[i - 1] === t[j - 1] ? 0 : 1;
            dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        }
    }
    return dp[s.length][t.length];
}

function chooseVideoFromHits(hits, query, isCountry) {
    if (!Array.isArray(hits) || !hits.length) return null;

    const token = normalizeText(query).split(" ").filter(Boolean)[0] || "";

    const filtered = hits.filter((hit) => {
        const tags = (hit.tags || "").toLowerCase();
        if (isCountry && tags.includes("flag")) return false;
        if (tags.includes("cartoon") || tags.includes("animation")) return false;
        return true;
    });

    const ranked = (filtered.length ? filtered : hits).sort((a, b) => {
        const tagsA = (a.tags || "").toLowerCase();
        const tagsB = (b.tags || "").toLowerCase();
        const scoreA = token && tagsA.includes(token) ? 1 : 0;
        const scoreB = token && tagsB.includes(token) ? 1 : 0;
        return scoreB - scoreA;
    });

    const hit = ranked[0];
    if (!hit || !hit.videos) return null;
    if (hit.videos.large) return hit.videos.large.url;
    if (hit.videos.medium) return hit.videos.medium.url;
    if (hit.videos.small) return hit.videos.small.url;
    return null;
}

function regionNameFromCode(countryCode) {
    if (!countryCode) return "";
    try {
        const displayName = new Intl.DisplayNames(["en"], { type: "region" });
        return displayName.of(countryCode.toUpperCase()) || countryCode.toUpperCase();
    } catch (_) {
        return countryCode.toUpperCase();
    }
}

function buildBackgroundQueries(queryName, queryType, countryCode) {
    const place = (queryName || "").trim();
    const normalizedPlace = normalizeText(place);
    const countryName = regionNameFromCode(countryCode);
    const countryContext = countryName ? `${place} ${countryName}` : place;

    if (normalizedPlace === "kolkata") {
        return [
            "Kolkata fisherman boat river",
            "Kolkata Hooghly river boat",
            "Kolkata ghat river",
            "Kolkata city skyline landmarks",
        ];
    }

    if (queryType === "country") {
        return [
            `${place} famous places travel landscape`,
            `${place} tourism scenic nature`,
            `${place} landscape`,
        ];
    }

    if (queryType === "state") {
        return [
            `${countryContext} state famous places`,
            `${countryContext} tourism landscape`,
            `${countryContext} nature scenic`,
        ];
    }

    return [
        `${countryContext} city skyline landmarks`,
        `${countryContext} tourism landscape`,
        `${countryContext} scenic`,
    ];
}

function tokenizeForRelevance(query) {
    return normalizeText(query)
        .split(" ")
        .filter((token) => token.length >= 3);
}

function hasUndesiredStyleTags(tagsValue) {
    const tags = normalizeText(tagsValue || "");
    if (!tags) return false;
    const blocked = ["cartoon", "animation", "animated", "anime", "illustration", "vector", "clipart", "drawing", "kid", "kids", "child", "children"];
    return blocked.some((token) => tags.includes(token));
}

function isRelevantHit(hit, relevanceTokens) {
    const tags = normalizeText(hit && hit.tags ? hit.tags : "");
    if (!tags) return false;
    if (hasUndesiredStyleTags(tags)) return false;
    if (tags.includes("flag")) return false;
    return relevanceTokens.some((token) => tags.includes(token));
}

function pickRelevantVideoUrl(hits, relevanceTokens) {
    if (!Array.isArray(hits) || !hits.length) return null;

    const relevantHits = hits.filter((hit) => isRelevantHit(hit, relevanceTokens));
    const chosenHits = relevantHits.length ? relevantHits : [];
    if (!chosenHits.length) return null;

    const ranked = [...chosenHits].sort((a, b) => {
        const tagsA = normalizeText(a.tags || "");
        const tagsB = normalizeText(b.tags || "");
        const scoreA = relevanceTokens.reduce((acc, token) => acc + (tagsA.includes(token) ? 1 : 0), 0);
        const scoreB = relevanceTokens.reduce((acc, token) => acc + (tagsB.includes(token) ? 1 : 0), 0);
        return scoreB - scoreA;
    });

    const hit = ranked[0];
    if (!hit || !hit.videos) return null;
    if (hit.videos.large) return hit.videos.large.url;
    if (hit.videos.medium) return hit.videos.medium.url;
    if (hit.videos.small) return hit.videos.small.url;
    return null;
}

function fetchVideoForQuery(videoQuery, relevanceTokens) {
    const videoApiUrl =
        "https://pixabay.com/api/videos/?key=45977150-2d9528ecf593e6b5287475c9b&q=" +
        encodeURIComponent(videoQuery) +
        "&per_page=25";

    return fetch(videoApiUrl)
        .then((response) => {
            if (!response.ok) throw new Error("Video request failed");
            return response.json();
        })
        .then((data) => pickRelevantVideoUrl(data.hits, relevanceTokens));
}

function fetchImageForQuery(imageQuery) {
    const imageApiUrl =
        "https://pixabay.com/api/?key=45977150-2d9528ecf593e6b5287475c9b&q=" +
        encodeURIComponent(imageQuery) +
        "&image_type=photo&per_page=20";

    return fetch(imageApiUrl)
        .then((response) => {
            if (!response.ok) throw new Error("Image request failed");
            return response.json();
        })
        .then((data) => (data.hits && data.hits[0] ? data.hits[0].largeImageURL : null));
}

function setBackgroundFromQuery(queryName, queryType, countryCode) {
    const queries = buildBackgroundQueries(queryName, queryType, countryCode);
    const normalizedQueryName = normalizeText(queryName);
    const isKolkataContext =
        normalizedQueryName.includes("kolkata") ||
        normalizedQueryName.includes("calcutta") ||
        normalizedQueryName.includes("howrah") ||
        normalizedQueryName.includes("bara bazar");

    const relevanceTokens = isKolkataContext
        ? ["kolkata", "howrah", "bridge", "hooghly", "ghat", "river", "tram", "india"]
        : tokenizeForRelevance(`${queryName} ${regionNameFromCode(countryCode)}`);

    const tryVideos = (index) => {
        if (index >= queries.length) return Promise.resolve(null);
        return fetchVideoForQuery(queries[index], relevanceTokens).then((videoUrl) => {
            if (videoUrl) return videoUrl;
            return tryVideos(index + 1);
        });
    };

    tryVideos(0)
        .then((videoUrl) => {
            if (videoUrl) {
                showBackgroundVideo(videoUrl);
                document.body.style.backgroundImage = "";
                pulseBackground();
                return;
            }

            if (isKolkataContext) {
                // For Kolkata, avoid showing unrelated fallback media.
                return;
            }

            return fetchImageForQuery(queries[0]).then((imageUrl) => {
                if (!imageUrl) return;
                hideBackgroundVideo();
                document.body.style.backgroundImage = `url(${imageUrl})`;
                pulseBackground();
            });
        })
        .catch(() => {
            // Keep current background when no media is available.
        });
}

function getCountryList() {
    if (countriesCache) {
        return Promise.resolve(countriesCache);
    }

    return fetch("https://restcountries.com/v3.1/all?fields=name,cca2,capital")
        .then((response) => {
            if (!response.ok) {
                throw new Error("Country list request failed");
            }
            return response.json();
        })
        .then((data) => {
            countriesCache = Array.isArray(data)
                ? data
                      .map((item) => {
                          const commonName = item && item.name && item.name.common ? item.name.common : "";
                          if (!commonName) return null;
                          const capital = Array.isArray(item.capital) && item.capital.length ? item.capital[0] : "";
                          return {
                              type: "country",
                              name: commonName,
                              countryCode: item.cca2 || "",
                              capital: capital,
                              label: commonName,
                              aliases: [commonName.toLowerCase()],
                          };
                      })
                      .filter(Boolean)
                : [];
            return countriesCache;
        })
        .catch(() => []);
}

function getCountryAliases(country) {
    const code = (country.countryCode || "").toUpperCase();
    const aliases = [country.name.toLowerCase()];

    if (code === "US") aliases.push("usa", "u.s.a", "united states", "america");
    if (code === "GB") aliases.push("uk", "u.k", "united kingdom", "britain", "england");
    if (code === "AE") aliases.push("uae", "u.a.e", "united arab emirates");

    return aliases.map((alias) => normalizeText(alias)).filter(Boolean);
}

function fetchCountrySuggestions(query) {
    return getCountryList().then((list) => {
        const normalizedQuery = normalizeText(query);
        if (!normalizedQuery) return [];

        return list
            .map((item) => {
                const code = normalizeText(item.countryCode || "");
                const aliases = getCountryAliases(item);
                const distance = levenshtein(normalizedQuery, item.name);
                const starts = normalizeText(item.name).startsWith(normalizedQuery);
                const includes = normalizeText(item.name).includes(normalizedQuery);
                const aliasExact = aliases.includes(normalizedQuery);
                const aliasStarts = aliases.some((alias) => alias.startsWith(normalizedQuery));
                const codeExact = code && code === normalizedQuery;

                // Strongly prioritize exact country code/alias match (e.g. USA -> United States).
                let score = starts ? -2 : includes ? 0 : distance;
                if (codeExact) score = -120;
                else if (aliasExact) score = -100;
                else if (aliasStarts) score = Math.min(score, -20);

                return { ...item, score, codeExact, aliasExact, aliasStarts };
            })
            .filter((item) => {
                // For very short queries, avoid noisy fuzzy matches.
                if (normalizedQuery.length <= 3) {
                    return item.codeExact || item.aliasExact || item.aliasStarts || normalizeText(item.name).startsWith(normalizedQuery);
                }
                return item.score <= Math.max(3, Math.floor(normalizedQuery.length * 0.45)) || item.score <= 0;
            })
            .sort((a, b) => {
                if (a.codeExact !== b.codeExact) return a.codeExact ? -1 : 1;
                if (a.aliasExact !== b.aliasExact) return a.aliasExact ? -1 : 1;
                return a.score - b.score;
            })
            .slice(0, 5);
    });
}

function fetchGeoCandidates(query) {
    const normalized = normalizeText(query);
    const prefix = normalized.slice(0, Math.min(4, normalized.length));

    const fullUrl =
        "https://api.openweathermap.org/geo/1.0/direct?q=" +
        encodeURIComponent(query) +
        "&limit=8&appid=" +
        weather.apikey;

    const prefixUrl =
        "https://api.openweathermap.org/geo/1.0/direct?q=" +
        encodeURIComponent(prefix) +
        "&limit=8&appid=" +
        weather.apikey;

    return Promise.all([
        fetch(fullUrl).then((r) => (r.ok ? r.json() : [])),
        prefix.length >= 3 ? fetch(prefixUrl).then((r) => (r.ok ? r.json() : [])) : Promise.resolve([]),
    ]).then(([fullResults, prefixResults]) => {
        const merged = [...(Array.isArray(fullResults) ? fullResults : []), ...(Array.isArray(prefixResults) ? prefixResults : [])];
        const seen = new Set();

        return merged.filter((item) => {
            const key = `${item.name}|${item.state || ""}|${item.country || ""}|${item.lat}|${item.lon}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    });
}

function fetchPlaceSuggestions(query) {
    const normalizedQuery = normalizeText(query);
    return fetchGeoCandidates(query)
        .then((candidates) => {
            return candidates
                .map((item) => {
                    const cityName = item.name || "";
                    const stateName = item.state || "";

                    const cityDistance = levenshtein(normalizedQuery, cityName);
                    const stateDistance = stateName ? levenshtein(normalizedQuery, stateName) : 999;
                    const useState = stateName && stateDistance + 1 < cityDistance;

                    const label = useState ? stateName : cityName;
                    const type = useState ? "state" : "city";
                    const distance = Math.min(cityDistance, stateDistance);
                    const starts = normalizeText(label).startsWith(normalizedQuery);
                    const includes = normalizeText(label).includes(normalizedQuery);
                    const score = starts ? -2 : includes ? 0 : distance;

                    return {
                        type,
                        name: label,
                        countryCode: item.country || "",
                        lat: item.lat,
                        lon: item.lon,
                        label,
                        score,
                    };
                })
                .filter((item) => item.label)
                .sort((a, b) => a.score - b.score)
                .slice(0, 8);
        })
        .catch(() => []);
}

let weather = {
    apikey: "f5450408b13af0a1ec215c4d18eec4f6",

    fetchweather: function (city, backgroundQuery, backgroundType) {
        setLoading(".card", true);

        fetch(
            "https://api.openweathermap.org/data/2.5/weather?q=" +
                city +
                "&appid=" +
                this.apikey +
                "&units=metric"
        )
            .then((response) => {
                if (!response.ok) {
                    throw new Error("No weather found");
                }
                return response.json();
            })
            .then((data) => this.displayweather(data, backgroundQuery, backgroundType))
            .catch((error) => {
                alert("No weather found");
                console.error("Error fetching city weather:", error);
            })
            .finally(() => {
                setLoading(".card", false);
            });
    },

    fetchweatherByCoords: function (lat, lon, backgroundQuery, backgroundType) {
        setLoading(".card", true);

        fetch(
            "https://api.openweathermap.org/data/2.5/weather?lat=" +
                lat +
                "&lon=" +
                lon +
                "&appid=" +
                this.apikey +
                "&units=metric"
        )
            .then((response) => {
                if (!response.ok) {
                    throw new Error("No weather found");
                }
                return response.json();
            })
            .then((data) => this.displayweather(data, backgroundQuery, backgroundType))
            .catch((error) => {
                alert("No weather found");
                console.error("Error fetching city weather by coords:", error);
            })
            .finally(() => {
                setLoading(".card", false);
            });
    },

    displayweather: function (data, backgroundQuery, backgroundType) {
        const { name, timezone } = data;
        const countryCode = data && data.sys ? data.sys.country : "";
        const { temp, humidity } = data.main;
        const { icon, description, main } = data.weather[0];
        const { speed } = data.wind;

        document.querySelector(".city").innerText = "Weather in " + name;
        startClock(".local-time", timezone, "main");
        document.querySelector(".temp").innerText = temp + "\u00B0C";
        document.querySelector(".weather_icon").src =
            "https://openweathermap.org/img/wn/" + icon + "@2x.png";
        document.querySelector(".description").innerText = "Description: " + description;
        document.querySelector(".humidity").innerText = "Humidity: " + humidity + "%";
        document.querySelector(".wind").innerText = "Wind Speed: " + speed + "km/h";

        animateUpdate(".card");
        applyWeatherAnimation(main, icon, temp);
        setBackgroundFromQuery(backgroundQuery || name, backgroundType || "place", countryCode);
    },

    search: function () {
        const city = searchInput.value.trim();
        if (city) {
            this.fetchweather(city, city, "place");
        }
    },
};

function hideSuggestions() {
    suggestionsBox.classList.add("hidden");
    suggestionsBox.innerHTML = "";
    suggestionItems = [];
    activeSuggestionIndex = -1;
}

function renderSuggestions(items) {
    if (!items.length) {
        hideSuggestions();
        return;
    }

    suggestionItems = items;
    activeSuggestionIndex = -1;
    suggestionsBox.innerHTML = items
        .map((item, index) => `<div class="suggestion-item" data-index="${index}">${item.label}</div>`)
        .join("");
    suggestionsBox.classList.remove("hidden");
}

function fetchSuggestions(query) {
    Promise.all([fetchCountrySuggestions(query), fetchPlaceSuggestions(query)])
        .then(([countries, places]) => {
            const combined = [...countries, ...places]
                .reduce((acc, item) => {
                    if (!acc.some((x) => x.type === item.type && normalizeText(x.label) === normalizeText(item.label))) {
                        acc.push(item);
                    }
                    return acc;
                }, [])
                .slice(0, 8);

            renderSuggestions(combined);
        })
        .catch(() => {
            hideSuggestions();
        });
}

function selectSuggestion(index) {
    const item = suggestionItems[index];
    if (!item) return;

    searchInput.value = item.label;
    hideSuggestions();

    if (item.type === "country") {
        weather.fetchweather(item.capital || item.name, item.name, "country");
        return;
    }

    weather.fetchweatherByCoords(item.lat, item.lon, item.name, item.type);
}

searchInput.addEventListener("input", function () {
    const query = searchInput.value.trim();

    clearTimeout(suggestionDebounce);
    if (query.length < 2) {
        hideSuggestions();
        return;
    }

    suggestionDebounce = setTimeout(() => {
        fetchSuggestions(query);
    }, 280);
});

searchInput.addEventListener("keydown", function (event) {
    if (suggestionsBox.classList.contains("hidden")) {
        if (event.key === "Enter") {
            weather.search();
        }
        return;
    }

    if (event.key === "ArrowDown") {
        event.preventDefault();
        activeSuggestionIndex = Math.min(activeSuggestionIndex + 1, suggestionItems.length - 1);
    } else if (event.key === "ArrowUp") {
        event.preventDefault();
        activeSuggestionIndex = Math.max(activeSuggestionIndex - 1, 0);
    } else if (event.key === "Enter") {
        event.preventDefault();
        if (activeSuggestionIndex >= 0) {
            selectSuggestion(activeSuggestionIndex);
        } else if (suggestionItems.length > 0) {
            selectSuggestion(0);
        } else {
            weather.search();
        }
        return;
    } else if (event.key === "Escape") {
        hideSuggestions();
        return;
    } else {
        return;
    }

    const nodes = suggestionsBox.querySelectorAll(".suggestion-item");
    nodes.forEach((node, index) => {
        node.classList.toggle("active", index === activeSuggestionIndex);
    });
});

suggestionsBox.addEventListener("mousedown", function (event) {
    const target = event.target.closest(".suggestion-item");
    if (!target) return;
    const index = Number(target.dataset.index);
    if (!Number.isNaN(index)) {
        selectSuggestion(index);
    }
});

document.addEventListener("click", function (event) {
    if (event.target === searchInput || suggestionsBox.contains(event.target)) {
        return;
    }
    hideSuggestions();
});

weather.fetchweather("kolkata", "kolkata", "city");

const button = document.getElementById("get-location");
const user_box = document.getElementById("user");

function gotlocation(position) {
    const lat = position.coords.latitude;
    const long = position.coords.longitude;
    use_cord(lat, long);
}

function failedToGet() {
    console.log("There was some issue");
    setLoading(".time", false);
    alert("Unable to access your location. Please allow location permission and try again.");
}

button.addEventListener("click", async () => {
    setLoading(".time", true);
    if (!navigator.geolocation) {
        setLoading(".time", false);
        alert("Geolocation is not supported in this browser.");
        return;
    }
    navigator.geolocation.getCurrentPosition(gotlocation, failedToGet);
});

function use_cord(lat, long) {
    const api = "f5450408b13af0a1ec215c4d18eec4f6";
    setLoading(".time", true);

    fetch(
        "https://api.openweathermap.org/data/2.5/weather?lat=" +
            lat +
            "&lon=" +
            long +
            "&appid=" +
            api +
            "&units=metric"
    )
        .then((response) => response.json())
        .then((data) => {
            const { name, timezone } = data;
            const { temp, humidity } = data.main;
            const { icon, description, main } = data.weather[0];
            const { speed } = data.wind;

            user_box.innerText = "";
            button.remove();
            document.querySelector(".user_city").innerText = "Weather in " + name;
            startClock(".user_local_time", timezone, "user");
            document.querySelector(".user_temp").innerText = temp + "\u00B0C";
            document.querySelector(".user_weather_icon").src =
                "https://openweathermap.org/img/wn/" + icon + "@2x.png";
            document.querySelector(".user_des").innerText = "Description: " + description;
            document.querySelector(".user_humi").innerText = "Humidity: " + humidity + "%";
            document.querySelector(".user_wind").innerText = "Wind Speed: " + speed + "km/h";

            animateUpdate(".time");
            applyWeatherAnimation(main, icon, temp);
        })
        .catch((error) => {
            console.error("Error fetching weather: ", error);
        })
        .finally(() => {
            setLoading(".time", false);
        });
}
