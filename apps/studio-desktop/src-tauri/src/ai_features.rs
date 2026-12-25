//! Keep only bounded, declarative capabilities. Never forward a catalog's
//! tool definitions, instructions, host names or arbitrary provider options.
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Features {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tools: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub streaming: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reasoning: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub images: Option<bool>,
}

fn advertises(items: &Value, flags: &[&str]) -> Option<bool> {
    let list = items.as_array()?;
    if list.is_empty() || !list.iter().all(Value::is_string) {
        return None;
    }
    Some(
        list.iter()
            .any(|entry| flags.contains(&entry.as_str().unwrap_or_default())),
    )
}

impl Features {
    pub fn reported(item: &Value) -> Option<Self> {
        let parameters = &item["supported_parameters"];
        let capabilities = &item["capabilities"];
        let feature = |key: &str| {
            let item = &capabilities[key];
            item.as_bool().or_else(|| item["supported"].as_bool())
        };
        let features = Self {
            tools: feature("tools")
                .or_else(|| advertises(parameters, &["tools"]))
                .or_else(|| advertises(capabilities, &["tools"])),
            streaming: feature("streaming"),
            reasoning: feature("reasoning")
                .or_else(|| feature("thinking"))
                .or_else(|| advertises(parameters, &["reasoning", "reasoning_effort"]))
                .or_else(|| advertises(capabilities, &["thinking", "reasoning"])),
            images: feature("vision")
                .or_else(|| advertises(&item["architecture"]["input_modalities"], &["image"]))
                .or_else(|| advertises(capabilities, &["vision"])),
        };
        (features != Self::default()).then_some(features)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn recognized_flags_only_and_no_guesses_from_names() {
        for item in [
            json!({"id":"vision-tools"}),
            json!({"capabilities":{"tools":"true"}}),
            json!({"supported_parameters":[{}, "tools"]}),
        ] {
            assert_eq!(Features::reported(&item), None);
        }
        let item = json!({"capabilities":["completion","tools","vision"]});
        assert_eq!(
            json!(Features::reported(&item)),
            json!({"tools":true,"images":true,"reasoning":false})
        );
        let item =
            json!({"capabilities":{"streaming":false,"tools":{"supported":true,"url":"private"}}});
        assert_eq!(
            json!(Features::reported(&item)),
            json!({"streaming":false,"tools":true})
        );
    }
}
