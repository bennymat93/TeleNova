#!/usr/bin/env python3
"""Moved to src/tools/clean_build.py (kept so old commands still work)."""
import os
import runpy
import sys

runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tools', 'clean_build.py'), run_name='__main__')
