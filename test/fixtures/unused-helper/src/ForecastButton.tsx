import { fetchForecast } from './api/weather';

export function ForecastButton() {
  return <button onClick={() => fetchForecast()}>Load forecast</button>;
}
