<?php
/**
 * Plugin Name:  Paycheck Calculator
 * Description:  50-state US paycheck calculator. Use [paycheck-calculator state="illinois"].
 * Version:      1.0.1
 * Author:       Paycheck Tools
 * License:      GPL v2 or later
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Prevent direct access.
}

/* ==========================================================================
   1. REGISTER ASSETS GLOBALLY
   Assets are registered (NOT enqueued) on every page load so WordPress
   knows about them. They will only be enqueued when the shortcode is
   actually rendered.  This avoids the "late enqueuing" problem in
   Elementor and other page builders.
   ========================================================================== */

add_action( 'wp_enqueue_scripts', 'pc_register_assets' );

function pc_register_assets() {

    $base_url = plugin_dir_url( __FILE__ );
    $version  = '1.0.1'; // Static version for production caching

    // -- CSS --
    wp_register_style(
        'pc-calculator-style',
        $base_url . 'style.css',
        array(),
        $version
    );

    // -- runtime.js (pure calculation engine, no dependencies) --
    wp_register_script(
        'pc-runtime',
        $base_url . 'runtime.js',
        array(),
        $version,
        true // Load in footer.
    );

    // -- ui-handler.js (UI layer, depends on runtime) --
    wp_register_script(
        'pc-ui-handler',
        $base_url . 'ui-handler.js',
        array( 'pc-runtime' ),
        $version,
        true // Load in footer.
    );
}

/* ==========================================================================
   2. SHORTCODE
   ========================================================================== */

add_shortcode( 'paycheck-calculator', 'pc_render_shortcode' );

function pc_render_shortcode( $atts ) {

    // ---- 1. Parse attributes ------------------------------------------------
    $atts = shortcode_atts( array(
        'state'     => '',
        'mode'      => 'annual',
        'filing'    => '',
        'frequency' => '',
    ), $atts, 'paycheck-calculator' );

    // Validate filing status against allowed values (silently fall back to empty if invalid)
    $filing = sanitize_text_field( $atts['filing'] );
    if ( ! empty( $filing ) && ! in_array( $filing, array( 'single', 'married', 'married_separate', 'head' ) ) ) {
        $filing = '';
    }

    // Map friendly frequency names to numeric pay-period codes
    $frequency = sanitize_text_field( $atts['frequency'] );
    $freq_map = array(
        'weekly'        => 52,
        'bi-weekly'     => 26,
        'semi-monthly'   => 24,
        'monthly'       => 12,
        'quad-weekly'   => 13,
        'quarterly'     => 4,
        'annually'      => 1,
    );
    $freq_code = '';
    if ( ! empty( $frequency ) && isset( $freq_map[ strtolower( $frequency ) ] ) ) {
        $freq_code = (string) $freq_map[ strtolower( $frequency ) ];
    }

    $state = sanitize_file_name( strtolower( trim( $atts['state'] ) ) );

    if ( empty( $state ) ) {
        return '<p style="color:red;font-weight:600;">⚠ Shortcode error: <code>state</code> attribute is required. Example: <code>[paycheck-calculator state="illinois"]</code></p>';
    }

    if ( $state === '_federal' || !preg_match('/^[a-z0-9-]+$/', $state) ) {
        return '<p style="color:red;font-weight:600;">⚠ Invalid state name.</p>';
    }

    // ---- 2. Verify state JSON exists ----------------------------------------
    $json_path = plugin_dir_path( __FILE__ ) . 'states/' . $state . '.json';

    if ( ! file_exists( $json_path ) ) {
        return '<p style="color:red;font-weight:600;">⚠ Shortcode error: No tax data found for state "<strong>' . esc_html( $state ) . '</strong>". Ensure <code>/states/' . esc_html( $state ) . '.json</code> exists.</p>';
    }

    // ---- 3. Read & Cache state JSON -----------------------------------------
    $federal_path  = plugin_dir_path( __FILE__ ) . 'states/_federal.json';
    $fed_mtime     = file_exists( $federal_path ) ? filemtime( $federal_path ) : 0;
    $transient_key = 'pc_json_' . $state . '_' . filemtime( $json_path ) . '_' . $fed_mtime;
    
    $json_data = get_transient( $transient_key );

    if ( false === $json_data ) {
        if ( ! file_exists( $json_path ) ) {
            return '<p style="color:red;font-weight:600;">⚠ Shortcode error: No tax data found for state "<strong>' . esc_html( $state ) . '</strong>".</p>';
        }
        $json_raw  = file_get_contents( $json_path );
        $json_data = json_decode( $json_raw, true );

        // --- Merge federal defaults for zero‑maintenance across tax years ---
        $federal_path = plugin_dir_path( __FILE__ ) . 'states/_federal.json';
        if ( file_exists( $federal_path ) ) {
            $federal_raw  = file_get_contents( $federal_path );
            $federal_data = json_decode( $federal_raw, true );
            if ( $federal_data ) {
                // ---- Build merged config: federal supplies all keys, state overrides what it needs ----
                $merged = array_replace_recursive( $federal_data, $json_data );

                // These array‑valued keys MUST come entirely from _federal.json (brackets, budget items, valid frequencies)
                $pure_federal_arrays = ['FEDERAL_BRACKETS', 'BUDGET_DEFAULTS', 'STATUTORY_LIMITS'];
                foreach ($pure_federal_arrays as $key) {
                    if (isset($federal_data[$key])) {
                        // Start with the federal whole‑array, then let the state override individual scalar limits
                        $merged[$key] = $federal_data[$key];
                        if ($key === 'STATUTORY_LIMITS' && isset($json_data['STATUTORY_LIMITS'])) {
                            // STATE WINS for individual SCALAR numeric limits only
                            foreach ($json_data['STATUTORY_LIMITS'] as $limKey => $limVal) {
                                if (is_numeric($limVal)) {
                                    $merged['STATUTORY_LIMITS'][$limKey] = $limVal;
                                }
                            }
                        }
                    }
                }
                // For BUDGET_DEFAULTS, let the state override items if it provides its own
                if (isset($json_data['BUDGET_DEFAULTS']['items'])) {
                    $merged['BUDGET_DEFAULTS']['items'] = $json_data['BUDGET_DEFAULTS']['items'];
                } elseif (isset($federal_data['BUDGET_DEFAULTS']['items'])) {
                    $merged['BUDGET_DEFAULTS']['items'] = $federal_data['BUDGET_DEFAULTS']['items'];
                }

                // LOCK FEDERAL BASELINE KEYS — these must never be overridden by a state JSON
                $federal_locked_keys = [
                    'FEDERAL_BRACKETS',
                    'STANDARD_DEDUCTION',
                    'DEPENDENT_CREDIT',
                    'SS_RATE',
                    'SS_WAGE_BASE',
                    'MEDICARE_RATE',
                    'MEDICARE_ADDITIONAL_RATE',
                    'MEDICARE_ADDITIONAL_THRESHOLD',
                    'FEDERAL_SUPPLEMENTAL',
                    'VALID_FILING_STATUSES',
                    'FILING_STATUSES_LABELED'
                ];
                foreach ($federal_locked_keys as $k) {
                    if (isset($federal_data[$k])) {
                        $merged[$k] = $federal_data[$k];
                    }
                }

                $json_data = $merged;
            }
        }
        // -----------------------------------------------------------------
        if ( ! $json_data ) {
            return '<p style="color:red;font-weight:600;">⚠ Shortcode error: Invalid JSON in <code>/states/' . esc_html( $state ) . '.json</code>.</p>';
        }
        set_transient( $transient_key, $json_data, 12 * HOUR_IN_SECONDS );
    }

    // Validate that states with "brackets" type include a "head" bracket definition.
    if (isset($json_data['state']['type']) && $json_data['state']['type'] === 'brackets') {
        if (empty($json_data['state']['brackets']['head'])) {
            return '<p style="color:red;font-weight:600;">⚠ Shortcode error: State uses progressive brackets but no "head" brackets defined in JSON. Add a "head" key inside the "brackets" object.</p>';
        }
    }

    $base64_config = base64_encode( wp_json_encode( $json_data ) );

    // ---- 4. ENQUEUE assets --------------------------------------------------
    wp_enqueue_style( 'pc-calculator-style' );
    wp_enqueue_script( 'pc-runtime' );
    wp_enqueue_script( 'pc-ui-handler' );

    // ---- 5. Load HTML template ----------------------------------------------
    $template_path = plugin_dir_path( __FILE__ ) . 'tools/template.html';
    if ( ! file_exists( $template_path ) ) {
        return '<p style="color:red;font-weight:600;">⚠ Shortcode error: Template file not found.</p>';
    }

    ob_start();
    include $template_path;
    $html = ob_get_clean();

    // ---- 6. Inject Config into Data Attribute -------------------------------
    $html = str_replace(
        'id="calculatorRoot"',
        'id="calculatorRoot" data-config="' . esc_attr( $base64_config ) . '" data-default-mode="' . esc_attr( $atts['mode'] ) . '" data-plugin-url="' . esc_attr( plugin_dir_url( __FILE__ ) ) . '"' .
    ( $filing ? ' data-default-filing="' . esc_attr( $filing ) . '"' : '' ) .
    ( $freq_code ? ' data-default-frequency="' . esc_attr( $freq_code ) . '"' : '' ),
        $html
    );

    // ---- 7. Additional Trust Signals ----------------------------------------
    $json_mtime = file_exists( $json_path ) ? filemtime( $json_path ) : time();
    $date_str = date( 'F j, Y', $json_mtime );
    
    $footer_line = '<p style="font-size:0.8rem;color:var(--pc-text-muted);text-align:center;margin-top:20px;">Tax data updated on ' . esc_html( $date_str ) . '.</p>';
    
    $state_name = isset($json_data['stateName']) ? $json_data['stateName'] : ucfirst($state);
    $version = '1.0.1';
    
    $json_ld = array(
        '@context' => 'https://schema.org',
        '@type' => 'SoftwareApplication',
        'name' => $state_name . ' Paycheck Calculator',
        'softwareVersion' => $version,
        'operatingSystem' => 'Any',
        'applicationCategory' => 'FinanceApplication',
    );
    
    $json_ld_script = '<script type="application/ld+json">' . wp_json_encode( $json_ld ) . '</script>';
    
    $html .= $footer_line . $json_ld_script;

    return $html;

}

/* ==========================================================================
   3. NEW ENHANCEMENTS
   ========================================================================== */

// --- Taxonomy Registration ---
add_action( 'init', 'pc_register_state_taxonomy' );
function pc_register_state_taxonomy() {
    $labels = array(
        'name'              => _x( 'States', 'taxonomy general name' ),
        'singular_name'     => _x( 'State', 'taxonomy singular name' ),
        'search_items'      => __( 'Search States' ),
        'all_items'         => __( 'All States' ),
        'parent_item'       => __( 'Parent State' ),
        'parent_item_colon' => __( 'Parent State:' ),
        'edit_item'         => __( 'Edit State' ),
        'update_item'       => __( 'Update State' ),
        'add_new_item'      => __( 'Add New State' ),
        'new_item_name'     => __( 'New State Name' ),
        'menu_name'         => __( 'States' ),
    );

    $args = array(
        'hierarchical'      => true,
        'labels'            => $labels,
        'show_ui'           => true,
        'show_admin_column' => true,
        'query_var'         => true,
        'rewrite'           => array( 'slug' => 'state' ),
        'public'            => true,
    );

    register_taxonomy( 'state', array( 'calculator' ), $args );
}

// --- Shortcode: State Calculators ---
add_shortcode( 'state_calculators', 'pc_render_state_calculators' );
function pc_render_state_calculators( $atts ) {
    $atts = shortcode_atts( array(
        'state' => '',
        'mode'  => '',
    ), $atts, 'state_calculators' );

    $state = sanitize_text_field( $atts['state'] );
    $mode  = sanitize_text_field( $atts['mode'] );

    if ( empty( $state ) ) {
        return '<p style="color:red;font-weight:600;">⚠ Shortcode error: <code>state</code> attribute is required. Example: <code>[state_calculators state="illinois"]</code></p>';
    }

    $args = array(
        'post_type'      => 'calculator',
        'post_status'    => 'publish',
        'posts_per_page' => -1,
        'meta_query'     => array(
            array(
                'key'     => 'state_name',
                'value'   => $state,
                'compare' => '=',
            ),
        ),
    );

    if ( ! empty( $mode ) ) {
        $args['meta_query'][] = array(
            'key'     => 'calculator_mode',
            'value'   => $mode,
            'compare' => '=',
        );
    }

    $query = new WP_Query( $args );

    if ( ! $query->have_posts() ) {
        return '<p>No calculators available for this state yet. Check back soon.</p>';
    }

    $output = '<div class="pc-state-link-grid">';
    while ( $query->have_posts() ) {
        $query->the_post();
        $output .= '<a class="pc-state-card" href="' . esc_url( get_permalink() ) . '">' . esc_html( get_the_title() ) . '</a>';
    }
    $output .= '</div>';

    wp_reset_postdata();

    return $output;
}

// --- Shortcode: All Calculators ---
add_shortcode( 'all_calculators', 'pc_render_all_calculators' );
function pc_render_all_calculators() {
    $terms = get_terms( array(
        'taxonomy'   => 'state',
        'hide_empty' => true,
    ) );

    if ( empty( $terms ) || is_wp_error( $terms ) ) {
        return '<p>No calculators found.</p>';
    }

    $output = '<div class="pc-card-grid">';

    foreach ( $terms as $term ) {
        $args = array(
            'post_type'      => 'calculator',
            'post_status'    => 'publish',
            'posts_per_page' => -1,
            'tax_query'      => array(
                array(
                    'taxonomy' => 'state',
                    'field'    => 'slug',
                    'terms'    => $term->slug,
                ),
            ),
        );

        $query = new WP_Query( $args );

        if ( $query->have_posts() ) {
            $calculators = array(
                'main'    => null,
                'hourly'  => null,
                'annual'  => null,
                'reverse' => null,
            );

            while ( $query->have_posts() ) {
                $query->the_post();
                $post_id = get_the_ID();
                $title = get_the_title();
                $permalink = get_permalink();
                $mode = get_post_meta( $post_id, 'calculator_mode', true );

                if ( ! $mode ) {
                    // Fallback to title check
                    if ( stripos( $title, 'Hourly' ) !== false ) {
                        $mode = 'hourly';
                    } elseif ( stripos( $title, 'Annual' ) !== false ) {
                        $mode = 'annual';
                    } elseif ( stripos( $title, 'Reverse' ) !== false ) {
                        $mode = 'reverse';
                    } else {
                        $mode = 'main';
                    }
                }

                if ( in_array( $mode, array( 'main', 'hourly', 'annual', 'reverse' ) ) ) {
                    $calculators[$mode] = array( 'title' => $title, 'link' => $permalink );
                }
            }

            // Fallback: If no 'main' found, use the first available
            if ( ! $calculators['main'] ) {
                foreach ( $calculators as $m => $calc ) {
                    if ( $calc ) {
                        $calculators['main'] = $calc;
                        unset($calculators[$m]);
                        break;
                    }
                }
            }

            $output .= '<div class="pc-state-card">';
            
            if ( $calculators['main'] ) {
                $output .= '<h3 class="pc-card-header"><a href="' . esc_url( $calculators['main']['link'] ) . '">' . esc_html( $term->name ) . '</a></h3>';
            } else {
                $output .= '<h3 class="pc-card-header">' . esc_html( $term->name ) . '</h3>';
            }

            // Sub-links
            $sub_links = array();
            foreach ( array( 'hourly', 'annual', 'reverse' ) as $m ) {
                if ( isset( $calculators[$m] ) && $calculators[$m] ) {
                    $sub_links[] = '<a href="' . esc_url( $calculators[$m]['link'] ) . '">' . esc_html( ucfirst($m) ) . '</a>';
                }
            }

            if ( ! empty( $sub_links ) ) {
                $output .= '<div class="pc-card-sublinks">';
                $output .= implode( ' | ', $sub_links );
                $output .= '</div>';
            }

            $output .= '</div>'; // End Card
        }
        wp_reset_postdata();
    }

    $output .= '</div>'; // End Grid

    return $output;
}


// --- Shortcode: Tax Rates Factsheet ---
add_shortcode( 'tax_rates_factsheet', 'pc_render_tax_rates_factsheet' );
function pc_render_tax_rates_factsheet( $atts ) {
    $atts = shortcode_atts( array(
        'year'  => '2026',
        'state' => '',
    ), $atts, 'tax_rates_factsheet' );

    $year  = sanitize_text_field( $atts['year'] );
    $state = sanitize_file_name( strtolower( trim( $atts['state'] ) ) );

    $federal_path = plugin_dir_path( __FILE__ ) . 'states/_federal.json';
    if ( ! file_exists( $federal_path ) ) {
        return '<p style="color:red;font-weight:600;">⚠ Error: Federal tax data file not found.</p>';
    }

    $federal_raw  = file_get_contents( $federal_path );
    $federal_data = json_decode( $federal_raw, true );

    if ( ! $federal_data ) {
        return '<p style="color:red;font-weight:600;">⚠ Error: Invalid Federal tax data.</p>';
    }

    $output = '<h2>Federal Tax Rates Factsheet (' . esc_html( $year ) . ')</h2>';

    // 1. Standard Deduction
    $output .= '<h3>Standard Deduction</h3>';
    $output .= '<table class="pc-data-table"><thead><tr><th>Filing Status</th><th class="pc-num-col">Amount</th></tr></thead><tbody>';
    foreach ( $federal_data['STANDARD_DEDUCTION'] as $status => $amount ) {
        $output .= '<tr><td>' . esc_html( ucfirst( str_replace('_', ' ', $status) ) ) . '</td><td class="pc-num-col">$' . number_format( $amount ) . '</td></tr>';
    }
    $output .= '</tbody></table>';

    // 2. FICA
    $output .= '<h3>FICA (Social Security &amp; Medicare)</h3>';
    $output .= '<table class="pc-data-table"><thead><tr><th>Tax</th><th class="pc-num-col">Rate</th><th class="pc-num-col">Wage Base / Threshold</th></tr></thead><tbody>';
    $output .= '<tr><td>Social Security</td><td class="pc-num-col">' . ( $federal_data['SS_RATE'] * 100 ) . '%</td><td class="pc-num-col">$' . number_format( $federal_data['SS_WAGE_BASE'] ) . '</td></tr>';
    $output .= '<tr><td>Medicare</td><td class="pc-num-col">' . ( $federal_data['MEDICARE_RATE'] * 100 ) . '%</td><td class="pc-num-col">No limit</td></tr>';
    $output .= '<tr><td>Additional Medicare</td><td class="pc-num-col">' . ( $federal_data['MEDICARE_ADDITIONAL_RATE'] * 100 ) . '%</td><td class="pc-num-col">On earnings over $' . number_format( $federal_data['MEDICARE_ADDITIONAL_THRESHOLD']['single'] ) . ' (Single)</td></tr>';
    $output .= '</tbody></table>';

    // 3. Other Federal Limits
    $output .= '<h3>Other Federal Limits</h3>';
    $output .= '<table class="pc-data-table"><thead><tr><th>Item</th><th class="pc-num-col">Limit / Rate</th></tr></thead><tbody>';
    $output .= '<tr><td>401(k) Annual Limit</td><td class="pc-num-col">$' . number_format( $federal_data['STATUTORY_LIMITS']['MAX_401K_ANNUAL'] ) . '</td></tr>';
    $output .= '<tr><td>Dependent Credit</td><td class="pc-num-col">$' . number_format( $federal_data['DEPENDENT_CREDIT'] ) . '</td></tr>';
    $output .= '<tr><td>Supplemental Withholding (Up to $1M)</td><td class="pc-num-col">' . ( $federal_data['FEDERAL_SUPPLEMENTAL']['lowRate'] * 100 ) . '%</td></tr>';
    $output .= '<tr><td>Supplemental Withholding (Over $1M)</td><td class="pc-num-col">' . ( $federal_data['FEDERAL_SUPPLEMENTAL']['highRate'] * 100 ) . '%</td></tr>';
    $output .= '</tbody></table>';

    // 4. Federal Tax Brackets
    $output .= '<h3>Federal Tax Brackets</h3>';
    foreach ( $federal_data['FEDERAL_BRACKETS'] as $status => $brackets ) {
        $output .= '<h4>' . esc_html( ucfirst( str_replace('_', ' ', $status) ) ) . '</h4>';
        $output .= '<table class="pc-data-table"><thead><tr><th>Bracket</th><th class="pc-num-col">Rate</th></tr></thead><tbody>';
        foreach ( $brackets as $bracket ) {
            $max_str = $bracket['max'] ? '$' . number_format( $bracket['max'] ) : 'and up';
            $output .= '<tr><td>$' . number_format( $bracket['min'] ) . ' to ' . $max_str . '</td><td class="pc-num-col">' . ( $bracket['rate'] * 100 ) . '%</td></tr>';
        }
        $output .= '</tbody></table>';
    }

    // State Data if requested
    if ( ! empty( $state ) ) {
        $state_path = plugin_dir_path( __FILE__ ) . 'states/' . $state . '.json';
        if ( file_exists( $state_path ) ) {
            $state_raw  = file_get_contents( $state_path );
            $state_data = json_decode( $state_raw, true );
            if ( $state_data ) {
                $output .= '<h2>' . esc_html( $state_data['stateName'] ) . ' Tax Rates</h2>';
                $output .= '<table class="pc-data-table"><thead><tr><th>Field</th><th class="pc-num-col">Value</th></tr></thead><tbody>';
                
                if ( isset( $state_data['state']['type'] ) ) {
                    $output .= '<tr><td>Tax Type</td><td>' . esc_html( $state_data['state']['type'] ) . '</td></tr>';
                    if ( $state_data['state']['type'] === 'flat' ) {
                        $output .= '<tr><td>Flat Rate</td><td>' . ( $state_data['state']['rate'] * 100 ) . '%</td></tr>';
                    }
                }
                
                if ( isset( $state_data['state']['allowances'] ) ) {
                    $output .= '<tr><td>Personal Allowance</td><td>$' . number_format( $state_data['state']['allowances']['personal']['single'] ) . ' (Single)</td></tr>';
                    $output .= '<tr><td>Dependent Allowance</td><td>$' . number_format( $state_data['state']['allowances']['dependent'] ) . '</td></tr>';
                }
                
                $output .= '</tbody></table>';
            }
        } else {
            $output .= '<p>Tax data not found for this state</p>';
        }
    }

    return $output;
}

// --- Admin Utility: Health Check ---
add_action( 'admin_menu', 'pc_add_health_check_page' );
function pc_add_health_check_page() {
    add_management_page(
        'Paycheck Calculator Health Check',
        'Paycheck Health Check',
        'manage_options',
        'pc-health-check',
        'pc_render_health_check_page'
    );
}

function pc_render_health_check_page() {
    if ( ! current_user_can( 'manage_options' ) ) {
        return;
    }

    echo '<div class="wrap"><h1>Paycheck Calculator Health Check</h1>';

    // 1. Verify _federal.json
    echo '<h2>Federal Data</h2>';
    $federal_path = plugin_dir_path( __FILE__ ) . 'states/_federal.json';
    if ( file_exists( $federal_path ) ) {
        $raw = file_get_contents( $federal_path );
        $json = json_decode( $raw, true );
        if ( $json ) {
            echo '<p style="color:green;">✔ _federal.json exists and is valid JSON.</p>';
            echo '<p>Last modified: ' . date( 'Y-m-d H:i:s', filemtime( $federal_path ) ) . '</p>';
        } else {
            echo '<p style="color:red;">✘ _federal.json contains invalid JSON.</p>';
        }
    } else {
        echo '<p style="color:red;">✘ _federal.json missing.</p>';
    }

    // 2. List state JSON files
    echo '<h2>State Data Files</h2>';
    $states_dir = plugin_dir_path( __FILE__ ) . 'states/';
    $files = glob( $states_dir . '*.json' );
    echo '<ul>';
    foreach ( $files as $file ) {
        if ( basename( $file ) === '_federal.json' ) {
            continue;
        }
        $raw = file_get_contents( $file );
        $json = json_decode( $raw, true );
        $status = $json ? '<span style="color:green;">✔ Valid</span>' : '<span style="color:red;">✘ Invalid JSON</span>';
        echo '<li>' . esc_html( basename( $file ) ) . ' - ' . $status . ' (Modified: ' . date( 'Y-m-d H:i:s', filemtime( $file ) ) . ')</li>';
    }
    echo '</ul>';

    // 3. Confirm shortcode registration
    echo '<h2>Shortcode Status</h2>';
    if ( shortcode_exists( 'paycheck-calculator' ) ) {
        echo '<p style="color:green;">✔ [paycheck-calculator] is registered.</p>';
    } else {
        echo '<p style="color:red;">✘ [paycheck-calculator] is NOT registered.</p>';
    }

    // 4. Test shortcode output
    echo '<h2>Shortcode Test</h2>';
    $test_output = do_shortcode( '[paycheck-calculator state="illinois"]' );
    if ( strpos( $test_output, 'calculatorRoot' ) !== false ) {
        echo '<p style="color:green;">✔ Shortcode test passed (contains calculatorRoot).</p>';
    } else {
        echo '<p style="color:red;">✘ Shortcode test failed or returned unexpected output.</p>';
        echo '<pre>' . esc_html( $test_output ) . '</pre>';
    }

    // 5. Check script registration
    echo '<h2>Script Registration</h2>';
    
    // Manually trigger registration to see if it works in this context
    pc_register_assets();
    
    global $wp_scripts;
    $runtime_registered = isset( $wp_scripts->registered['pc-runtime'] );
    $ui_handler_registered = isset( $wp_scripts->registered['pc-ui-handler'] );

    if ( $runtime_registered ) {
        echo '<p style="color:green;">✔ pc-runtime registered successfully in this check.</p>';
    } else {
        echo '<p style="color:red;">✘ pc-runtime failed to register.</p>';
    }

    if ( $ui_handler_registered ) {
        echo '<p style="color:green;">✔ pc-ui-handler registered successfully in this check.</p>';
    } else {
        echo '<p style="color:red;">✘ pc-ui-handler failed to register.</p>';
    }

    echo '</div>';
}



