#!/usr/bin/env python3
"""Hebrew gold labels (speaker / listener gender, listener number) of the aligned corpus -> TSV for pivot_js_check.mjs.
usage: python3 -I gold_dump.py <folder> <out.tsv>"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pivot_signal import load, he_gold_builder
eps = load(sys.argv[1]); gold, _ = he_gold_builder(eps)
with open(sys.argv[2], 'w', encoding='utf-8') as f:
    for sid, e in sorted(eps.items()):
        for i, he in enumerate(e['he']):
            g = gold(he)
            if g: f.write('\t'.join([sid, str(i), g.get('spk', ''), g.get('adr', ''), g.get('num', '')]) + '\n')
