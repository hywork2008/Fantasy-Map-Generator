import { mountCitySimulator } from "./ui/CitySimulatorPage";
import "./ui/city-simulator.css";

const root = document.getElementById("city-simulator-root");
if (!root) throw new Error("City Simulator: #city-simulator-root not found");
mountCitySimulator(root);
