"""The show castles by part id: seats built or rebuilt for pleasure and display from the sixteenth century on, whose ground
is among the City Editor's reference castles (docs/plan/ce-meshless-show-castles.md)."""

from bojnice import bojnice
from chambord import chambord
from chenonceau import chenonceau
from culzean import culzean
from hohenzollern import hohenzollern
from neuschwanstein import neuschwanstein

SHOW_CASTLES = {
    "show.bojnice": bojnice,
    "show.chambord": chambord,
    "show.chenonceau": chenonceau,
    "show.culzean": culzean,
    "show.hohenzollern": hohenzollern,
    "show.neuschwanstein": neuschwanstein,
}
