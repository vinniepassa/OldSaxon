"""Minimal reader for Penn-style .psd corpora (CorpusSearch format)."""
import re

class Tree:
    __slots__ = ('label', 'children', 'word')
    def __init__(self, label, children=None, word=None):
        self.label, self.children, self.word = label, children or [], word
    def is_leaf(self): return self.word is not None
    def leaves(self):
        if self.is_leaf(): yield self
        else:
            for c in self.children: yield from c.leaves()
    def subtrees(self):
        yield self
        for c in self.children: yield from c.subtrees()
    def __repr__(self):
        if self.is_leaf(): return f'({self.label} {self.word})'
        return '(' + self.label + ' ' + ' '.join(map(repr, self.children)) + ')'

TOKEN = re.compile(r'\(|\)|[^\s()]+')

def read_trees(path):
    text = open(path, encoding='utf-8').read()
    toks = TOKEN.findall(text)
    i, n = 0, len(toks)
    def parse():
        nonlocal i
        assert toks[i] == '('; i += 1
        if toks[i] == '(':                         # unlabeled wrapper "( (IP ...) (ID ...))"
            kids = []
            while toks[i] != ')':
                kids.append(parse())
            i += 1
            return Tree('', kids)
        label = toks[i]; i += 1
        if toks[i] != '(' and toks[i] != ')':      # leaf
            word = toks[i]; i += 1
            while toks[i] != ')':                  # tolerate stray extra tokens
                word += ' ' + toks[i]; i += 1
            i += 1
            return Tree(label, word=word)
        kids = []
        while toks[i] != ')':
            kids.append(parse())
        i += 1
        return Tree(label, kids)
    trees = []
    while i < n:
        if toks[i] == '(':
            trees.append(parse())
        else:
            i += 1
    return trees
