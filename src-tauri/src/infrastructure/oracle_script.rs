#[derive(Debug, PartialEq, Eq)]
pub enum SqlScriptError {
    QuotedTextUnclosed,
    BlockCommentUnclosed,
    PlsqlBlockUnterminated,
}

fn first_sql_keyword(statement: &str) -> Option<String> {
    let mut remaining = statement;
    loop {
        remaining = remaining.trim_start();
        if remaining.is_empty() {
            return None;
        }
        if let Some(comment) = remaining.strip_prefix("--") {
            let (_, rest) = comment.split_once('\n')?;
            remaining = rest;
            continue;
        }
        if let Some(comment) = remaining.strip_prefix("/*") {
            let end = comment.find("*/")?;
            remaining = &comment[end + 2..];
            continue;
        }

        let keyword_end = remaining
            .find(|character: char| !character.is_ascii_alphanumeric() && character != '_')
            .unwrap_or(remaining.len());
        if keyword_end == 0 {
            return None;
        }
        return Some(remaining[..keyword_end].to_ascii_uppercase());
    }
}

fn push_statement<'a>(sql: &'a str, start: usize, end: usize, output: &mut Vec<&'a str>) {
    let statement = sql[start..end].trim();
    if first_sql_keyword(statement).is_some() {
        output.push(statement);
    }
}

/// Split a fixed Oracle script into executable statements without splitting
/// quoted text, comments, or anonymous PL/SQL blocks.
pub fn split_sql_statements(sql: &str) -> Result<Vec<&str>, SqlScriptError> {
    let bytes = sql.as_bytes();
    let mut statements = Vec::new();
    let mut statement_start = 0;
    let mut index = 0;
    let mut in_single_quote = false;
    let mut in_double_quote = false;
    let mut in_line_comment = false;
    let mut in_block_comment = false;
    let mut in_plsql_block = false;

    while index < bytes.len() {
        if (index == 0 || bytes[index - 1] == b'\n')
            && !in_single_quote
            && !in_double_quote
            && !in_line_comment
            && !in_block_comment
        {
            let line_end = sql[index..]
                .find('\n')
                .map_or(sql.len(), |offset| index + offset);
            if sql[index..line_end].trim() == "/" {
                push_statement(sql, statement_start, index, &mut statements);
                statement_start = if line_end < bytes.len() {
                    line_end + 1
                } else {
                    line_end
                };
                index = statement_start;
                in_plsql_block = false;
                continue;
            }
        }

        let byte = bytes[index];
        if in_line_comment {
            if byte == b'\n' {
                in_line_comment = false;
            }
            index += 1;
            continue;
        }
        if in_block_comment {
            if byte == b'*' && bytes.get(index + 1) == Some(&b'/') {
                in_block_comment = false;
                index += 2;
            } else {
                index += 1;
            }
            continue;
        }
        if in_single_quote {
            if byte == b'\'' && bytes.get(index + 1) == Some(&b'\'') {
                index += 2;
            } else {
                if byte == b'\'' {
                    in_single_quote = false;
                }
                index += 1;
            }
            continue;
        }
        if in_double_quote {
            if byte == b'"' && bytes.get(index + 1) == Some(&b'"') {
                index += 2;
            } else {
                if byte == b'"' {
                    in_double_quote = false;
                }
                index += 1;
            }
            continue;
        }

        match byte {
            b'-' if bytes.get(index + 1) == Some(&b'-') => {
                in_line_comment = true;
                index += 2;
            }
            b'/' if bytes.get(index + 1) == Some(&b'*') => {
                in_block_comment = true;
                index += 2;
            }
            b'\'' => {
                in_single_quote = true;
                index += 1;
            }
            b'"' => {
                in_double_quote = true;
                index += 1;
            }
            b';' => {
                if !in_plsql_block
                    && matches!(
                        first_sql_keyword(&sql[statement_start..index]).as_deref(),
                        Some("BEGIN" | "DECLARE")
                    )
                {
                    in_plsql_block = true;
                }
                if in_plsql_block {
                    index += 1;
                } else {
                    push_statement(sql, statement_start, index, &mut statements);
                    statement_start = index + 1;
                    index += 1;
                }
            }
            _ => index += 1,
        }
    }

    if in_single_quote || in_double_quote {
        return Err(SqlScriptError::QuotedTextUnclosed);
    }
    if in_block_comment {
        return Err(SqlScriptError::BlockCommentUnclosed);
    }
    if in_plsql_block {
        return Err(SqlScriptError::PlsqlBlockUnterminated);
    }

    push_statement(sql, statement_start, sql.len(), &mut statements);
    Ok(statements)
}

#[cfg(test)]
mod tests {
    use super::{SqlScriptError, first_sql_keyword, split_sql_statements};

    #[test]
    fn keeps_anonymous_plsql_blocks_together_and_removes_sqlplus_slash() {
        let script = r#"
GRANT CREATE SESSION TO TEST_USER;
BEGIN
  dbms_resource_manager_privs.grant_system_privilege(
    grantee_name => 'TEST_USER',
    privilege_name => 'ADMINISTER_RESOURCE_MANAGER',
    admin_option => false);
END;
/
GRANT CONNECT TO TEST_USER;
"#;

        let statements = split_sql_statements(script).unwrap();

        assert_eq!(statements.len(), 3);
        assert!(statements[1].starts_with("BEGIN"));
        assert!(statements[1].contains("END;"));
        assert!(!statements[1].contains("\n/"));
        assert!(statements[2].starts_with("GRANT CONNECT"));
    }

    #[test]
    fn does_not_split_semicolons_inside_quoted_values_or_comments() {
        let script = r#"
-- this comment; is not a statement
ALTER USER TEST_USER IDENTIFIED BY 'first;second';
GRANT CONNECT TO TEST_USER;
"#;

        let statements = split_sql_statements(script).unwrap();

        assert_eq!(statements.len(), 2);
        assert!(statements[0].contains("'first;second'"));
        assert!(statements[1].starts_with("GRANT CONNECT"));
    }

    #[test]
    fn rejects_anonymous_plsql_without_a_sqlplus_terminator() {
        assert_eq!(
            split_sql_statements("BEGIN\n  NULL;\nEND;"),
            Err(SqlScriptError::PlsqlBlockUnterminated)
        );
    }

    #[test]
    fn keeps_the_embedded_user_template_plsql_block_as_one_statement() {
        let template = include_str!("../../../src/Utils/auxUserOracle.txt");
        let rendered = template.replace(":vUsuario", "TEST_USER");
        let statements = split_sql_statements(&rendered).unwrap();
        let plsql_block = statements
            .iter()
            .find(|statement| first_sql_keyword(statement).as_deref() == Some("BEGIN"))
            .expect("the user template contains its resource-manager PL/SQL block");

        assert!(
            plsql_block
                .trim_end()
                .to_ascii_uppercase()
                .ends_with("END;")
        );
        assert!(
            !statements
                .iter()
                .any(|statement| { statement.trim().eq_ignore_ascii_case("END") })
        );
        assert!(
            statements
                .iter()
                .all(|statement| !statement.contains(":vUsuario"))
        );
    }
}
