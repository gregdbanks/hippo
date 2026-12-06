use std::collections::BTreeMap;

fn main() {
    let home = app_lib::util::paths::home_dir();
    let events = app_lib::util::skill_usage::scan_all(&home);
    let mut counts: BTreeMap<String, (usize, usize)> = BTreeMap::new();
    for e in &events {
        let entry = counts.entry(e.skill.clone()).or_default();
        match e.kind {
            app_lib::util::skill_usage::UsageKind::Loaded => entry.0 += 1,
            app_lib::util::skill_usage::UsageKind::Typed => entry.1 += 1,
        }
    }
    let mut rows: Vec<_> = counts.into_iter().collect();
    rows.sort_by(|a, b| (b.1 .0 + b.1 .1).cmp(&(a.1 .0 + a.1 .1)).then(a.0.cmp(&b.0)));
    println!("{} events", events.len());
    for (skill, (loaded, typed)) in rows {
        println!("{:<40} loaded {:>3}  typed {:>3}", skill, loaded, typed);
    }
}
