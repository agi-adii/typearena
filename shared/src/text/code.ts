import type { CodeLanguage, Difficulty } from '../types.js';

export interface CodeSnippet {
  id: string;
  language: CodeLanguage;
  title: string;
  difficulty: Difficulty;
  code: string;
}

export const CODE_SNIPPETS: CodeSnippet[] = [
  // Python
  {
    id: 'py-1',
    language: 'python',
    title: 'Binary Search',
    difficulty: 'easy',
    code: `def binary_search(nums, target):
    left, right = 0, len(nums) - 1
    while left <= right:
        mid = (left + right) // 2
        if nums[mid] == target:
            return mid
        elif nums[mid] < target:
            left = mid + 1
        else:
            right = mid - 1
    return -1`,
  },
  {
    id: 'py-2',
    language: 'python',
    title: 'Word Frequency Counter',
    difficulty: 'medium',
    code: `def count_words(sentence: str) -> dict[str, int]:
    counts: dict[str, int] = {}
    for raw in sentence.lower().split():
        word = raw.strip(".,!?;:")
        if word:
            counts[word] = counts.get(word, 0) + 1
    return dict(sorted(counts.items(), key=lambda x: -x[1]))`,
  },
  {
    id: 'py-3',
    language: 'python',
    title: 'LRU Cache Helper',
    difficulty: 'hard',
    code: `from collections import OrderedDict

class LruCache:
    def __init__(self, capacity: int):
        self.capacity = capacity
        self.store = OrderedDict()

    def get(self, key: str):
        if key not in self.store:
            return None
        self.store.move_to_end(key)
        return self.store[key]`,
  },

  // C
  {
    id: 'c-1',
    language: 'c',
    title: 'Reverse String In-Place',
    difficulty: 'easy',
    code: `#include <string.h>

void reverse_str(char *s) {
    int i = 0;
    int j = (int)strlen(s) - 1;
    while (i < j) {
        char tmp = s[i];
        s[i++] = s[j];
        s[j--] = tmp;
    }
}`,
  },
  {
    id: 'c-2',
    language: 'c',
    title: 'GCD & LCM',
    difficulty: 'medium',
    code: `int gcd(int a, int b) {
    while (b != 0) {
        int rem = a % b;
        a = b;
        b = rem;
    }
    return a;
}

int lcm(int a, int b) {
    return (a / gcd(a, b)) * b;
}`,
  },
  {
    id: 'c-3',
    language: 'c',
    title: 'Ring Buffer Push',
    difficulty: 'hard',
    code: `typedef struct {
    int data[64];
    int head;
    int tail;
} RingBuffer;

int ring_push(RingBuffer *rb, int val) {
    int next = (rb->head + 1) % 64;
    if (next == rb->tail) return 0;
    rb->data[rb->head] = val;
    rb->head = next;
    return 1;
}`,
  },

  // C++
  {
    id: 'cpp-1',
    language: 'cpp',
    title: 'Two Sum with Map',
    difficulty: 'easy',
    code: `#include <unordered_map>
#include <vector>

std::pair<int, int> twoSum(const std::vector<int>& nums, int target) {
    std::unordered_map<int, int> seen;
    for (int i = 0; i < (int)nums.size(); ++i) {
        int need = target - nums[i];
        if (seen.count(need)) return {seen[need], i};
        seen[nums[i]] = i;
    }
    return {-1, -1};
}`,
  },
  {
    id: 'cpp-2',
    language: 'cpp',
    title: 'Template Clamp',
    difficulty: 'medium',
    code: `template <typename T>
constexpr T clampValue(T val, T low, T high) {
    if (val < low) return low;
    if (val > high) return high;
    return val;
}`,
  },
  {
    id: 'cpp-3',
    language: 'cpp',
    title: 'RAII Timer Guard',
    difficulty: 'hard',
    code: `#include <chrono>
#include <iostream>

class ScopedTimer {
    std::chrono::steady_clock::time_point start_;
public:
    ScopedTimer() : start_(std::chrono::steady_clock::now()) {}
    ~ScopedTimer() {
        auto end = std::chrono::steady_clock::now();
        auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(end - start_).count();
        std::cout << "Elapsed: " << ms << " ms\\n";
    }
};`,
  },

  // Java
  {
    id: 'java-1',
    language: 'java',
    title: 'Palindrome Check',
    difficulty: 'easy',
    code: `public class Strings {
    public static boolean isPalindrome(String text) {
        String clean = text.toLowerCase().replaceAll("[^a-z0-9]", "");
        int left = 0, right = clean.length() - 1;
        while (left < right) {
            if (clean.charAt(left++) != clean.charAt(right--)) {
                return false;
            }
        }
        return true;
    }
}`,
  },
  {
    id: 'java-2',
    language: 'java',
    title: 'Stream Average WPM',
    difficulty: 'medium',
    code: `import java.util.List;

public class Metrics {
    public static double averageWpm(List<Integer> scores) {
        return scores.stream()
            .filter(s -> s > 0)
            .mapToInt(Integer::intValue)
            .average()
            .orElse(0.0);
    }
}`,
  },
  {
    id: 'java-3',
    language: 'java',
    title: 'Thread-Safe Counter',
    difficulty: 'hard',
    code: `import java.util.concurrent.atomic.AtomicInteger;

public final class ScoreCounter {
    private final AtomicInteger count = new AtomicInteger(0);

    public int incrementAndGet() {
        return count.incrementAndGet();
    }

    public int current() {
        return count.get();
    }
}`,
  },

  // JavaScript
  {
    id: 'js-1',
    language: 'javascript',
    title: 'Debounce Utility',
    difficulty: 'easy',
    code: `export function debounce(fn, delayMs) {
  let timerId = null;
  return (...args) => {
    if (timerId) clearTimeout(timerId);
    timerId = setTimeout(() => fn(...args), delayMs);
  };
}`,
  },
  {
    id: 'js-2',
    language: 'javascript',
    title: 'Group By Key',
    difficulty: 'medium',
    code: `export function groupBy(items, selectKey) {
  return items.reduce((acc, item) => {
    const key = selectKey(item);
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});
}`,
  },
  {
    id: 'js-3',
    language: 'javascript',
    title: 'Async Retry with Backoff',
    difficulty: 'hard',
    code: `export async function retryAsync(task, retries = 3, baseMs = 200) {
  let lastError;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      return await task();
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, baseMs * 2 ** attempt));
    }
  }
  throw lastError;
}`,
  },
];
