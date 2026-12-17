import ast, builtins, glob, sys
B = set(dir(builtins)) | {'__file__', '__name__', '__doc__'}
found = 0
for f in sorted(glob.glob(sys.argv[1] + '/**/*.py', recursive=True)):
    # 11.13.0: the skip looked for '\\' only, so on Linux / macOS the qa and native folders were scanned too
    r = f[len(sys.argv[1]):].replace('\\', '/')
    if '/native/' in r or '/qa/' in r: continue
    tree = ast.parse(open(f, encoding='utf-8').read(), f)
    defined = set()
    for n in ast.walk(tree):
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)): defined.add(n.name)
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
            a = n.args
            for x in a.args + a.kwonlyargs + getattr(a, 'posonlyargs', []): defined.add(x.arg)
            if a.vararg: defined.add(a.vararg.arg)
            if a.kwarg: defined.add(a.kwarg.arg)
        if isinstance(n, (ast.Import, ast.ImportFrom)):
            for al in n.names: defined.add((al.asname or al.name).split('.')[0])
        if isinstance(n, ast.Name) and isinstance(n.ctx, (ast.Store, ast.Del)): defined.add(n.id)
        if isinstance(n, ast.ExceptHandler) and n.name: defined.add(n.name)
        if isinstance(n, (ast.Global, ast.Nonlocal)): defined.update(n.names)
    for n in ast.walk(tree):
        if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load) and n.id not in defined and n.id not in B:
            print('  %s:%d  %s' % (f.replace(sys.argv[1], ''), n.lineno, n.id))
            found += 1
# 11.13.0: it printed the undefined names and exited 0, so the CI step "Undefined names" could never fail
print('checked' if not found else 'UNDEFINED: %d name(s)' % found)
sys.exit(1 if found else 0)
