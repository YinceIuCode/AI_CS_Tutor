import pytest

from modules.common.config import settings
from modules.common.response import Verdict
from modules.exercise.evaluate import Judge


@pytest.fixture(autouse=True)
def _force_process_backend(monkeypatch, tmp_path):
    """Keep this suite independent of host user-namespace support."""
    monkeypatch.setattr(settings, "api_judge_backend", "process")
    monkeypatch.setattr(settings, "api_judge_temp_dir", tmp_path / "judge")


PRIME_CPP = r"""
#include <iostream>
int main() {
    int t;
    std::cin >> t;
    while (t--) {
        long long n;
        std::cin >> n;
        bool p = n >= 2;
        for (long long i = 2; i * i <= n; i++)
            if (n % i == 0) { p = false; break; }
        std::cout << (p ? "YES" : "NO") << "\n";
    }
}
"""

MAX_SUBARRAY_PY = """
n = int(input())
a = list(map(int, input().split()))
best = cur = a[0]
for x in a[1:]:
    cur = max(x, cur + x)
    best = max(best, cur)
print(best)
"""


def run(tmp_path, stdin, expected, source, lang):
    (tmp_path / "in").write_text(stdin)
    (tmp_path / "out").write_text(expected)
    return Judge().test(tmp_path / "in", tmp_path / "out", source, lang)


def test_prime_cpp(tmp_path):
    r = run(
        tmp_path, "5\n1\n2\n9\n13\n97\n", "NO\nYES\nNO\nYES\nYES\n", PRIME_CPP, "cpp"
    )
    assert r.verdict == Verdict.AC


def test_max_subarray_python(tmp_path):
    r = run(tmp_path, "9\n-2 1 -3 4 -1 2 1 -5 4\n", "6\n", MAX_SUBARRAY_PY, "python")
    assert r.verdict == Verdict.AC
