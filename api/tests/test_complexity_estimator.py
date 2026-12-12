from modules.exercise.complexity import estimate_cpp_complexity
from services.rag.roadmap_pipeline import normalize_problem_markdown


def test_tinh_diem_tb_is_constant_time_and_space():
    code = """
    #include <iostream>
    #include <iomanip>
    using namespace std;

    double tinhDiemTB(double diem1, double diem2, double diem3) {
        return (diem1 + diem2 + diem3) / 3.0;
    }

    int main() {
        double a, b, c;
        cin >> a >> b >> c;
        double avg = tinhDiemTB(a, b, c);
        if (avg >= 5.0) {
            cout << fixed << setprecision(2) << avg << endl;
        } else {
            cout << "Fail" << endl;
        }
        return 0;
    }
    """
    est = estimate_cpp_complexity(code)
    assert est.time_complexity == "O(1)"
    assert est.space_complexity == "O(1)"


def test_binary_search_loop_is_log_n():
    code = """
    #include <iostream>
    #include <vector>
    using namespace std;

    int binarySearch(const vector<int>& arr, int target) {
        int l = 0, r = (int)arr.size() - 1;
        while (l <= r) {
            int mid = (l + r) / 2;
            if (arr[mid] == target) return mid;
            if (arr[mid] < target) l = mid + 1;
            else r = mid - 1;
        }
        return -1;
    }
    """
    est = estimate_cpp_complexity(code)
    assert est.time_complexity == "O(log N)"
    assert est.space_complexity == "O(N)"


def test_linear_loop_is_on():
    code = """
    #include <iostream>
    using namespace std;
    int main() {
        int n, sum = 0;
        cin >> n;
        for (int i = 0; i < n; ++i) {
            int x;
            cin >> x;
            sum += x;
        }
        cout << sum;
        return 0;
    }
    """
    est = estimate_cpp_complexity(code)
    assert est.time_complexity == "O(N)"
    assert est.space_complexity == "O(1)"


def test_nested_loops_is_n_squared():
    code = """
    #include <iostream>
    using namespace std;
    int main() {
        int n;
        cin >> n;
        for (int i = 0; i < n; ++i) {
            for (int j = 0; j < n; ++j) {
                cout << i + j;
            }
        }
        return 0;
    }
    """
    est = estimate_cpp_complexity(code)
    assert est.time_complexity == "O(N^2)"
    assert est.space_complexity == "O(1)"


def test_recursive_halving_is_log_n():
    code = """
    int power(int base, int exp) {
        if (exp == 0) return 1;
        int half = power(base, exp / 2);
        return (exp % 2 == 0) ? half * half : half * half * base;
    }
    """
    est = estimate_cpp_complexity(code)
    assert est.time_complexity == "O(log N)"
    assert est.space_complexity == "O(log N)"


def test_recursive_sum_of_digits_div_10_is_log_n():
    code = """
    int sumOfDigits(int n) {
        if (n == 0) return 0;
        return (n % 10) + sumOfDigits(n / 10);
    }
    """
    est = estimate_cpp_complexity(code)
    assert est.time_complexity == "O(log N)"
    assert est.space_complexity == "O(log N)"


def test_linear_recursion_is_on():
    code = """
    long long factorial(int n) {
        if (n <= 1) return 1;
        return n * factorial(n - 1);
    }
    """
    est = estimate_cpp_complexity(code)
    assert est.time_complexity == "O(N)"
    assert est.space_complexity == "O(N)"


def test_branching_recursion_is_exponential():
    code = """
    int fib(int n) {
        if (n <= 1) return n;
        return fib(n - 1) + fib(n - 2);
    }
    """
    est = estimate_cpp_complexity(code)
    assert est.time_complexity == "O(2^N)"
    assert est.space_complexity == "O(N)"


def test_normalize_problem_markdown_preserves_cpp_headers():
    raw = (
        "Viết chương trình dùng <iostream> và <iomanip>.<br>"
        "<b>Đầu vào:</b> 3 số thực.<br/><strong>Đầu ra:</strong> <i>Điểm trung bình</i>."
    )
    cleaned = normalize_problem_markdown(raw)
    assert "<iostream>" in cleaned
    assert "<iomanip>" in cleaned
    assert "<br>" not in cleaned
    assert "<b>" not in cleaned
    assert "**Đầu vào:**" in cleaned
    assert "**Đầu ra:**" in cleaned
    assert "*Điểm trung bình*" in cleaned
