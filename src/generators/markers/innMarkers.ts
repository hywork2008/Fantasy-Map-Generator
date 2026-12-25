/** Roadside inns and taverns: candidates, names and menus. */

import { worldContext } from "@/context/worldContext";
import type { PackedGraph } from "@/types/PackedGraph";
import { capitalize, P, ra } from "@/utils";
import { Routes } from "../routes-generator";
import type { MarkerHost } from "./markerHost";

const COLORS = [
  "Dark",
  "Light",
  "Bright",
  "Golden",
  "White",
  "Black",
  "Red",
  "Pink",
  "Purple",
  "Blue",
  "Green",
  "Yellow",
  "Amber",
  "Orange",
  "Brown",
  "Grey"
];

const INN_ANIMALS = [
  "Antelope",
  "Ape",
  "Badger",
  "Bear",
  "Beaver",
  "Bison",
  "Boar",
  "Buffalo",
  "Cat",
  "Crane",
  "Crocodile",
  "Crow",
  "Deer",
  "Dog",
  "Eagle",
  "Elk",
  "Fox",
  "Goat",
  "Goose",
  "Hare",
  "Hawk",
  "Heron",
  "Horse",
  "Hyena",
  "Ibis",
  "Jackal",
  "Jaguar",
  "Lark",
  "Leopard",
  "Lion",
  "Mantis",
  "Marten",
  "Moose",
  "Mule",
  "Narwhal",
  "Owl",
  "Panther",
  "Rat",
  "Raven",
  "Rook",
  "Scorpion",
  "Shark",
  "Sheep",
  "Snake",
  "Spider",
  "Swan",
  "Tiger",
  "Turtle",
  "Wolf",
  "Wolverine",
  "Camel",
  "Falcon",
  "Hound",
  "Ox"
];

const INN_ADJECTIVES = [
  "New",
  "Good",
  "High",
  "Old",
  "Great",
  "Big",
  "Major",
  "Happy",
  "Main",
  "Huge",
  "Far",
  "Beautiful",
  "Fair",
  "Prime",
  "Ancient",
  "Golden",
  "Proud",
  "Lucky",
  "Fat",
  "Honest",
  "Giant",
  "Distant",
  "Friendly",
  "Loud",
  "Hungry",
  "Magical",
  "Superior",
  "Peaceful",
  "Frozen",
  "Divine",
  "Favorable",
  "Brave",
  "Sunny",
  "Flying"
];

const COOKING_METHODS = [
  "Boiled",
  "Grilled",
  "Roasted",
  "Spit-roasted",
  "Stewed",
  "Stuffed",
  "Jugged",
  "Mashed",
  "Baked",
  "Braised",
  "Poached",
  "Marinated",
  "Pickled",
  "Smoked",
  "Dried",
  "Dry-aged",
  "Corned",
  "Fried",
  "Pan-fried",
  "Deep-fried",
  "Dressed",
  "Steamed",
  "Cured",
  "Syrupped",
  "Flame-Broiled"
];

const COURSES = [
  "beef",
  "pork",
  "bacon",
  "chicken",
  "lamb",
  "chevon",
  "hare",
  "rabbit",
  "hart",
  "deer",
  "antlers",
  "bear",
  "buffalo",
  "badger",
  "beaver",
  "turkey",
  "pheasant",
  "duck",
  "goose",
  "teal",
  "quail",
  "pigeon",
  "seal",
  "carp",
  "bass",
  "pike",
  "catfish",
  "sturgeon",
  "escallop",
  "pie",
  "cake",
  "pottage",
  "pudding",
  "onions",
  "carrot",
  "potato",
  "beet",
  "garlic",
  "cabbage",
  "eggplant",
  "eggs",
  "broccoli",
  "zucchini",
  "pepper",
  "olives",
  "pumpkin",
  "spinach",
  "peas",
  "chickpea",
  "beans",
  "rice",
  "pasta",
  "bread",
  "apples",
  "peaches",
  "pears",
  "melon",
  "oranges",
  "mango",
  "tomatoes",
  "cheese",
  "corn",
  "rat tails",
  "pig ears"
];

const DRINK_TYPES = [
  "hot",
  "cold",
  "fire",
  "ice",
  "smoky",
  "misty",
  "shiny",
  "sweet",
  "bitter",
  "salty",
  "sour",
  "sparkling",
  "smelly"
];

const DRINKS = [
  "wine",
  "brandy",
  "gin",
  "whisky",
  "rom",
  "beer",
  "cider",
  "mead",
  "liquor",
  "spirits",
  "vodka",
  "tequila",
  "absinthe",
  "nectar",
  "milk",
  "kvass",
  "kumis",
  "tea",
  "water",
  "juice",
  "sap"
];

export function listInns(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.pop[i] > 5 && Routes.isCrossroad(i));
}

export function addInn(id: string) {
  const typeName = P(0.3) ? "inn" : "tavern";
  const isAnimalThemed = P(0.7);
  const animal = ra(INN_ANIMALS);
  const name = isAnimalThemed
    ? P(0.6)
      ? `${ra(COLORS)} ${animal}`
      : `${ra(INN_ADJECTIVES)} ${animal}`
    : `${ra(INN_ADJECTIVES)} ${capitalize(typeName)}`;
  const meal = isAnimalThemed && P(0.3) ? animal : ra(COURSES);
  const course = `${ra(COOKING_METHODS)} ${meal}`.toLowerCase();
  const drink = `${P(0.5) ? ra(DRINK_TYPES) : ra(COLORS)} ${ra(DRINKS)}`.toLowerCase();
  const legend = `A big and famous roadside ${typeName}. Delicious ${course} with ${drink} is served here.`;
  worldContext.notes.push({ id, name: `The ${name}`, legend });
}
