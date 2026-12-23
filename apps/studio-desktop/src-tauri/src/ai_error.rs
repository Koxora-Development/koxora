//! Keep untrusted provider diagnostics separate from chat replies and local failures.
use regex::Regex;
use serde::Serialize;
use serde_json::Value;
use std::sync::LazyLock;

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum AiError {
    Code(&'static str),
    Provider {
        code: &'static str,
        status: Option<u16>,
        message: Option<String>,
    },
}

impl From<&'static str> for AiError {
    fn from(code: &'static str) -> Self {
        Self::Code(code)
    }
}

// Reject the whole field if it resembles a credential, header, URL, trace or
// echoed input. Redacting fragments can expose the remainder of a secret.
fn diagnostic(text: &str, key: Option<&str>) -> Option<String> {
    static SENSITIVE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(concat!(
            r"(?i)sk-|bearer|authorization|cookie|api[ _-]?key|password|secret|credential|",
            r"\b(?:token|auth|basic|key|session)\b\s*[:=]|\bbasic\s+\S+|",
            r"\b\w+-[\w-]+\s*:|[a-z0-9_=-]{32,}|://|www\.|",
            r"\b(?:data|javascript|mailto|file|location|host|origin|referer|accept)\s*:|",
            r"traceback|stack\s*trace|\bat\s+\S+\s*\(|/(?:home|users|var|tmp)/|",
            r"\b(?:prompt|input|messages?|body|request|instructions?|content|response|",
            r"headers?|completion|file|attachments?|workspace|diagram|trace)\s*[:=]",
            r#"|\b(?:prompt|input|user|text|content|file|messages?)\s+["']"#
        ))
        .expect("static provider diagnostic filter")
    });
    if text.len() > 4096
        || key.is_some_and(|k| !k.is_empty() && text.contains(k))
        || !text
            .chars()
            .all(|c| c.is_alphanumeric() || " .,:;!?%'’\"()-_+/".contains(c))
        || SENSITIVE.is_match(text)
    {
        return None;
    }
    let text = text.trim();
    (!text.is_empty()).then(|| text.chars().take(320).collect())
}

fn reasoning_rejected(param: Option<&str>, text: &str) -> bool {
    if matches!(
        param,
        Some(
            "reasoning_effort"
                | "reasoning"
                | "reasoning.effort"
                | "thinking"
                | "thinking.type"
                | "think"
        )
    ) {
        return true;
    }
    static PARAMETER: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?i)\b(?:reasoning(?:[ _-]effort)?|thinking)\b|["']think["']|\b(?:parameter|field|option)[: ]+think\b"#)
            .expect("static reasoning parameter filter")
    });
    static REJECTION: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)unsupported|not support|not allowed|invalid|unknown|unrecognized|must be|cannot|not permitted|required|not available")
            .expect("static reasoning rejection filter")
    });
    PARAMETER.is_match(text) && REJECTION.is_match(text)
}

pub fn provider_error(
    status: u16,
    data: &[u8],
    key: Option<&str>,
    reasoning_off: bool,
) -> Option<AiError> {
    let failure = |code, message| {
        Some(AiError::Provider {
            code,
            status: Some(status),
            message,
        })
    };
    if matches!(status, 401 | 403) {
        return failure("auth", None);
    }
    if status != 200 && !(400..=599).contains(&status) {
        return failure("provider", None);
    }
    let body = serde_json::from_slice::<Value>(data).unwrap_or_default();
    let has_error = |value: &Value| !value.is_null() && value != false && value != "";
    // Compatible providers can report a failed generation inside an HTTP 200
    // choice. Only inspect the first choice, whose reply would otherwise be used.
    let nested = &body["choices"][0]["error"];
    let (error, fallback) = if !has_error(&body["error"]) && has_error(nested) {
        (nested, &Value::Null)
    } else {
        (&body["error"], &body)
    };
    if status == 200 && !has_error(error) {
        return None;
    }
    if matches!(error["code"].as_u64(), Some(401 | 403))
        || matches!(error["code"].as_str(), Some("401" | "403"))
    {
        return failure("auth", None);
    }
    let field = |name: &str| error[name].as_str().or_else(|| fallback[name].as_str());
    let kind = field("code")
        .or_else(|| field("type"))
        .or_else(|| error.as_str());
    let text = error["message"]
        .as_str()
        .or_else(|| error.as_str())
        .or_else(|| fallback["message"].as_str())
        .or_else(|| fallback["detail"].as_str())
        .unwrap_or_default();
    // A generation can fail inside HTTP 200 after streaming has started.
    // Preserve the actual HTTP status rather than inventing a transport error.
    let api_code = error["code"]
        .as_u64()
        .and_then(|n| u16::try_from(n).ok())
        .or_else(|| field("code").and_then(|v| v.parse::<u16>().ok()));
    let code = match (
        if status == 200 {
            api_code.unwrap_or(status)
        } else {
            status
        },
        kind,
    ) {
        (408 | 504, _) | (_, Some("timeout" | "request_timeout" | "provider_timeout")) => {
            "providerTimeout"
        }
        (503 | 529, _) | (_, Some("overloaded_error" | "service_unavailable")) => "unavailable",
        (429, _) => "limit",
        (404, _) => "notFound",
        (_, Some("invalid_api_key" | "authentication_error" | "permission_error")) => {
            return failure("auth", None);
        }
        (_, Some("rate_limit_error" | "rate_limit_exceeded")) => "limit",
        (_, Some("model_not_found")) => "notFound",
        (
            _,
            Some(
                "context_length_exceeded"
                | "context_window_exceeded"
                | "model_context_window_exceeded",
            ),
        ) => return failure("contextLimit", None),
        (200 | 400 | 422, _) if reasoning_off && reasoning_rejected(field("param"), text) => {
            "reasoning"
        }
        _ => "provider",
    };
    failure(code, diagnostic(text, key))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn check(status: u16, body: Value, code: &str, message: Option<&str>) {
        let error = provider_error(status, body.to_string().as_bytes(), Some("local-key"), true);
        assert_eq!(
            serde_json::to_value(error.unwrap()).unwrap(),
            json!({"code": code, "status": status, "message": message})
        );
    }

    #[test]
    fn keep_local_codes_and_successful_replies_unchanged() {
        assert_eq!(
            serde_json::to_value(AiError::from("keyring")).unwrap(),
            "keyring"
        );
        for data in [
            b"".as_slice(),
            br#"{"message":"ok","error":null}"#,
            br#"{"choices":[{"message":{"error":"quoted"}}]}"#,
            br#"{"models":[]}"#,
        ] {
            assert_eq!(provider_error(200, data, None, false), None);
        }
    }

    #[test]
    fn distinguishes_provider_limits_from_local_timeouts_including_sse_errors() {
        check(504, json!({}), "providerTimeout", None);
        check(200, json!({"error":{"code":408}}), "providerTimeout", None);
        check(
            200,
            json!({"choices":[{"error":{"code":"503"}}]}),
            "unavailable",
            None,
        );
        check(200, json!({"error":{"code":429}}), "limit", None);
        check(
            529,
            json!({"error":{"message":"Busy"}}),
            "unavailable",
            Some("Busy"),
        );
    }

    #[test]
    fn extract_only_the_recognized_json_diagnostic() {
        check(
            400,
            json!({"error":{"code":"context_length_exceeded","message":"Too much input"}}),
            "contextLimit",
            None,
        );
        check(
            200,
            json!({"choices":[{"error":{"code":"context_window_exceeded"}}]}),
            "contextLimit",
            None,
        );
        check(
            400,
            json!({"error":{"param":"reasoning.effort"}}),
            "reasoning",
            None,
        );
        check(
            429,
            json!({"error":{"message":"Rate limit reached","trace":"private"}}),
            "limit",
            Some("Rate limit reached"),
        );
        check(
            200,
            json!({"error":"Model is loading","response":"private"}),
            "provider",
            Some("Model is loading"),
        );
        check(
            404,
            json!({"message":"Model not found"}),
            "notFound",
            Some("Model not found"),
        );
        check(
            400,
            json!({"error":{"code":"model_not_found"}}),
            "notFound",
            None,
        );
        check(
            422,
            json!({"detail":"Invalid model"}),
            "provider",
            Some("Invalid model"),
        );
        check(
            422,
            json!({"detail":[{"input":"private"}]}),
            "provider",
            None,
        );
        check(302, json!({"message":"Redirect"}), "provider", None);
        assert_eq!(
            provider_error(502, b"private body", None, false),
            Some(AiError::Provider {
                code: "provider",
                status: Some(502),
                message: None,
            })
        );
    }

    #[test]
    fn filter_first_choice_errors_even_on_http_success() {
        check(
            200,
            json!({"choices":[{"error":{"message":"Model unavailable"},"message":{"content":"partial"}}]}),
            "provider",
            Some("Model unavailable"),
        );
        check(
            200,
            json!({"error":null,"choices":[{"error":{"code":"rate_limit_exceeded","message":"local-key"}}]}),
            "limit",
            None,
        );
        for code in [json!(401), json!("403"), json!("authentication_error")] {
            check(
                200,
                json!({"choices":[{"error":{"code":code,"message":"Private"}}]}),
                "auth",
                None,
            );
        }
        check(
            200,
            json!({"choices":[{"error":{},"message":"Private"}],"detail":"Private"}),
            "provider",
            None,
        );
        let body =
            json!({"choices":[{"error":false,"message":{"content":"OK"}},{"error":"ignored"}]});
        assert_eq!(
            provider_error(200, body.to_string().as_bytes(), None, false),
            None
        );
    }

    #[test]
    fn omit_authentication_errors_and_unsafe_diagnostics() {
        for status in [401, 403] {
            check(status, json!({"message":"Private"}), "auth", None);
        }
        for message in [
            "A local-key was supplied",
            "invalid Bearer example",
            "sk-test",
            "Incorrect API key provided: private",
            "Your prompt 'private' was rejected",
            "X-Api-Key: hidden",
            "https://example.test/hidden",
            "Traceback (most recent call last)",
            "failure\nat /home/test",
            "prompt: private",
            "message: private",
            "invalid JSON {\"messages\":[]}",
            "<b>error</b>",
            "\u{202e}spoof",
            " ",
        ] {
            check(400, json!({"error":{"message":message}}), "provider", None);
        }
        let long = "模型 ".repeat(120);
        let short: String = long.chars().take(320).collect();
        check(500, json!({"message":long}), "provider", Some(&short));
    }

    #[test]
    fn classify_only_rejections_of_a_requested_reasoning_option() {
        let message = "Unsupported parameter: reasoning_effort";
        let body = json!({"error":{"message": message}});
        check(422, body.clone(), "reasoning", Some(message));
        check(400, json!({"error":{"param":"think"}}), "reasoning", None);
        check(
            400,
            json!({"error":"Unknown field 'think'"}),
            "reasoning",
            Some("Unknown field 'think'"),
        );
        check(
            400,
            json!({"error":"Invalid model"}),
            "provider",
            Some("Invalid model"),
        );
        assert!(matches!(
            provider_error(422, body.to_string().as_bytes(), None, false),
            Some(AiError::Provider {
                code: "provider",
                ..
            })
        ));
    }
}
