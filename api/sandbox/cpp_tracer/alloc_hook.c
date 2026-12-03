#define _GNU_SOURCE
#include <dlfcn.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#define MAX_ALLOCS 4096

struct AllocEntry {
    uintptr_t ptr;
    size_t size;
};

struct AllocEntry __offbyone_allocs[MAX_ALLOCS];
int __offbyone_alloc_count = 0;

typedef void *(*malloc_fn)(size_t);
typedef void *(*calloc_fn)(size_t, size_t);
typedef void *(*realloc_fn)(void *, size_t);
typedef void (*free_fn)(void *);

static malloc_fn real_malloc = NULL;
static calloc_fn real_calloc = NULL;
static realloc_fn real_realloc = NULL;
static free_fn real_free = NULL;

static __thread int in_hook = 0;
static char early_buf[4096];
static size_t early_used = 0;

static void init_hooks(void) {
    if (real_malloc) {
        return;
    }
    in_hook = 1;
    real_malloc = (malloc_fn)dlsym(RTLD_NEXT, "malloc");
    real_calloc = (calloc_fn)dlsym(RTLD_NEXT, "calloc");
    real_realloc = (realloc_fn)dlsym(RTLD_NEXT, "realloc");
    real_free = (free_fn)dlsym(RTLD_NEXT, "free");
    in_hook = 0;
}

static void record_alloc(uintptr_t ptr, size_t size) {
    if (!ptr) {
        return;
    }
    int free_slot = -1;
    for (int i = 0; i < __offbyone_alloc_count; ++i) {
        if (__offbyone_allocs[i].ptr == ptr) {
            __offbyone_allocs[i].size = size;
            return;
        }
        if (free_slot == -1 && __offbyone_allocs[i].size == 0) {
            free_slot = i;
        }
    }
    if (free_slot != -1) {
        __offbyone_allocs[free_slot].ptr = ptr;
        __offbyone_allocs[free_slot].size = size;
    } else if (__offbyone_alloc_count < MAX_ALLOCS) {
        __offbyone_allocs[__offbyone_alloc_count].ptr = ptr;
        __offbyone_allocs[__offbyone_alloc_count].size = size;
        __offbyone_alloc_count++;
    }
}

static void record_free(uintptr_t ptr) {
    if (!ptr) {
        return;
    }
    for (int i = 0; i < __offbyone_alloc_count; ++i) {
        if (__offbyone_allocs[i].ptr == ptr) {
            __offbyone_allocs[i].size = 0;
            return;
        }
    }
}

static int is_early_ptr(void *ptr) {
    uintptr_t p = (uintptr_t)ptr;
    uintptr_t start = (uintptr_t)early_buf;
    return p >= start && p < start + sizeof(early_buf);
}

void *malloc(size_t size) {
    if (!real_malloc) {
        init_hooks();
    }
    if (in_hook) {
        return real_malloc ? real_malloc(size) : NULL;
    }
    in_hook = 1;
    void *ptr = real_malloc(size);
    if (ptr) {
        record_alloc((uintptr_t)ptr, size);
    }
    in_hook = 0;
    return ptr;
}

void *calloc(size_t nmemb, size_t size) {
    if (in_hook || !real_calloc) {
        if (!real_calloc && !in_hook) {
            init_hooks();
        }
        if (in_hook || !real_calloc) {
            size_t total = nmemb * size;
            size_t aligned = (early_used + 15) & ~(size_t)15;
            if (aligned + total <= sizeof(early_buf)) {
                void *res = early_buf + aligned;
                memset(res, 0, total);
                early_used = aligned + total;
                return res;
            }
            return NULL;
        }
    }
    in_hook = 1;
    void *ptr = real_calloc(nmemb, size);
    if (ptr) {
        record_alloc((uintptr_t)ptr, nmemb * size);
    }
    in_hook = 0;
    return ptr;
}

void *realloc(void *ptr, size_t size) {
    if (!real_realloc) {
        init_hooks();
    }
    if (is_early_ptr(ptr)) {
        void *fresh = malloc(size);
        if (fresh && ptr) {
            memcpy(fresh, ptr, size < sizeof(early_buf) ? size : sizeof(early_buf));
        }
        return fresh;
    }
    if (in_hook) {
        return real_realloc ? real_realloc(ptr, size) : NULL;
    }
    in_hook = 1;
    void *res = real_realloc(ptr, size);
    if (size == 0) {
        record_free((uintptr_t)ptr);
    } else if (res) {
        if (ptr && res != ptr) {
            record_free((uintptr_t)ptr);
        }
        record_alloc((uintptr_t)res, size);
    }
    in_hook = 0;
    return res;
}

void free(void *ptr) {
    if (!ptr || is_early_ptr(ptr)) {
        return;
    }
    if (!real_free) {
        init_hooks();
    }
    if (in_hook) {
        if (real_free) {
            real_free(ptr);
        }
        return;
    }
    in_hook = 1;
    record_free((uintptr_t)ptr);
    real_free(ptr);
    in_hook = 0;
}
