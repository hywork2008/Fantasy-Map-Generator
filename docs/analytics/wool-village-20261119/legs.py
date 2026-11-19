"""Stages of the wool pairs in a stages.mts legs file: python3 legs.py legs.json"""
import json, sys
from collections import Counter
legs = json.load(open(sys.argv[1]))["woolLegs"]
c = Counter(l["stage"] + (":" + l["reason"] if "reason" in l else "") for l in legs.values())
print(len(legs), dict(c.most_common()))
