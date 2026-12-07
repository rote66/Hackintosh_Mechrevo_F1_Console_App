#pragma once

namespace f1 {
// Each ticket is public, single-use, and scoped to one registry service.
// The UI must check its own ticket before asking the administrator to grant it.
template<class Host> class AppGrant {
    using Task = typename Host::Task;
    Task pending{}, active{};
    unsigned counter=0;
    static void drop(Task &t) { if (t) { Host::release(t); t=Task{}; } }
public:
    unsigned prepare(Task t) {
        if (!t || counter==~0u) return 0;
        Host::retain(t); drop(pending); pending=t;
        return ++counter;
    }
    bool check(Task t,unsigned n) const { return t && t==pending && n==counter; }
    bool grant(unsigned n,bool administrator) {
        if (!administrator || !pending || n!=counter) return false;
        drop(active); active=pending; pending=Task{}; return true;
    }
    bool allows(Task t) const { return t && active==t; }
    void close(Task t) { if (pending==t) drop(pending); if (active==t) drop(active); }
    void clear() { drop(pending); drop(active); }
};
}
