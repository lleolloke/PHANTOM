export async function fetchWeather(city: string) {
  const response = await fetch(`/api/weather?city=${city}`);
  return response.json();
}

async function fetchLocalForecast() {
  return fetch('/api/forecast/local').then((response) => response.json());
}

export async function fetchForecast() {
  return fetch('/api/forecast').then((response) => response.json());
}
